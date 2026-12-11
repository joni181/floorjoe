use rand::seq::SliceRandom;
use serde::{Deserialize, Serialize};
use tokio::sync::watch;
use uuid::Uuid;

#[cfg(test)]
mod tests;

const MAX_PLAYERS: usize = 8;
const ROWS: usize = 3;
const COLUMNS: usize = 4;
const LAPS: usize = 6;
type Card = u8;
type GridView = [[Option<Card>; COLUMNS]; ROWS];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rejection {
    InvalidName,
    RoomNotFound,
    Unauthorized,
    LobbyClosed,
    RoomFull,
    StaleRevision,
    WrongRole,
    NeedPlayers,
    WrongPhase,
    NotYourTurn,
    InvalidPosition,
    OccupiedPosition,
    EmptyPile,
}

#[derive(Deserialize)]
pub struct Command {
    revision: u64,
    action: Action,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Action {
    Start,
    Rematch,
    ChoosePile { source: Pile },
    PlaceCard { row: usize, column: usize },
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Pile {
    Draw,
    Discard,
}

#[derive(Clone, Copy, Serialize)]
#[serde(tag = "role", rename_all = "snake_case")]
enum Viewer {
    Player { player_id: usize, is_host: bool },
    Pile,
}

#[derive(Serialize)]
pub struct Session {
    pub token: Uuid,
    #[serde(flatten)]
    viewer: Viewer,
}

struct Player {
    name: String,
    token: Uuid,
}

#[derive(Serialize)]
struct PlayerView {
    id: usize,
    name: String,
}

#[derive(Serialize)]
pub struct Snapshot {
    room_code: String,
    revision: u64,
    you: Viewer,
    players: Vec<PlayerView>,
    phase: PhaseView,
    grid: Option<GridView>,
    pending_card: Option<Card>,
    piles: Option<PilesView>,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum PhaseView {
    Lobby,
    ChoosePile {
        active_player_id: usize,
        lap: usize,
    },
    PlaceCard {
        active_player_id: usize,
        lap: usize,
    },
    Finished {
        scores: Vec<Score>,
        winners: Vec<usize>,
    },
}

#[derive(Serialize)]
struct PilesView {
    draw_count: usize,
    discard_top: Option<Card>,
}

pub struct Room {
    code: String,
    players: Vec<Player>,
    pile_token: Uuid,
    game: Option<Game>,
    revision: watch::Sender<u64>,
}

impl Room {
    pub fn new(code: String, host_name: String) -> Result<(Self, Session, Session), Rejection> {
        let host = Player::new(host_name)?;
        let host_session = host.session(0);
        let pile_token = Uuid::new_v4();
        let pile_session = Session {
            token: pile_token,
            viewer: Viewer::Pile,
        };
        let (revision, _) = watch::channel(0);
        let room = Self {
            code,
            players: vec![host],
            pile_token,
            game: None,
            revision,
        };
        Ok((room, host_session, pile_session))
    }

    pub fn join(&mut self, name: String) -> Result<Session, Rejection> {
        if self.game.is_some() {
            return Err(Rejection::LobbyClosed);
        }
        if self.players.len() == MAX_PLAYERS {
            return Err(Rejection::RoomFull);
        }
        let player = Player::new(name)?;
        let session = player.session(self.players.len());
        self.players.push(player);
        self.advance_revision();
        Ok(session)
    }

    pub fn snapshot(&self, token: Uuid) -> Result<Snapshot, Rejection> {
        Ok(self.view(self.viewer(token)?))
    }

    pub fn subscribe(&self, token: Uuid) -> Result<(Snapshot, watch::Receiver<u64>), Rejection> {
        Ok((self.snapshot(token)?, self.revision.subscribe()))
    }

    pub fn command(&mut self, token: Uuid, command: Command) -> Result<Snapshot, Rejection> {
        let viewer = self.viewer(token)?;
        if command.revision != *self.revision.borrow() {
            return Err(Rejection::StaleRevision);
        }

        match (command.action, viewer) {
            (Action::Start, Viewer::Player { is_host: true, .. }) => {
                if self.game.is_some() {
                    return Err(Rejection::WrongPhase);
                }
                if self.players.len() < 2 {
                    return Err(Rejection::NeedPlayers);
                }
                self.game = Some(Game::deal(self.players.len()));
            }
            (Action::Rematch, Viewer::Player { is_host: true, .. }) => {
                if !matches!(self.game_mut()?.turn, Turn::Finished(_)) {
                    return Err(Rejection::WrongPhase);
                }
                self.game = Some(Game::deal(self.players.len()));
            }
            (Action::ChoosePile { source }, Viewer::Pile) => {
                self.game_mut()?.choose_pile(source)?;
            }
            (Action::PlaceCard { row, column }, Viewer::Player { player_id, .. }) => {
                self.game_mut()?.place_card(player_id, row, column)?;
            }
            _ => return Err(Rejection::WrongRole),
        }

        self.advance_revision();
        Ok(self.view(viewer))
    }

    fn game_mut(&mut self) -> Result<&mut Game, Rejection> {
        self.game.as_mut().ok_or(Rejection::WrongPhase)
    }

    fn advance_revision(&self) {
        self.revision.send_modify(|revision| *revision += 1);
    }

    fn viewer(&self, token: Uuid) -> Result<Viewer, Rejection> {
        if token == self.pile_token {
            return Ok(Viewer::Pile);
        }
        self.players
            .iter()
            .position(|player| player.token == token)
            .map(Viewer::player)
            .ok_or(Rejection::Unauthorized)
    }

    fn view(&self, viewer: Viewer) -> Snapshot {
        let mut snapshot = Snapshot {
            room_code: self.code.clone(),
            revision: *self.revision.borrow(),
            you: viewer,
            players: self
                .players
                .iter()
                .enumerate()
                .map(|(id, player)| PlayerView {
                    id,
                    name: player.name.clone(),
                })
                .collect(),
            phase: PhaseView::Lobby,
            grid: None,
            pending_card: None,
            piles: None,
        };
        if let Some(game) = &self.game {
            snapshot.phase = game.phase();
            match viewer {
                Viewer::Player { player_id, .. } => {
                    snapshot.grid = Some(game.grid_view(player_id));
                    if player_id == game.active_player()
                        && let Turn::PlaceCard(card) = game.turn
                    {
                        snapshot.pending_card = Some(card);
                    }
                }
                Viewer::Pile => {
                    snapshot.piles = Some(PilesView {
                        draw_count: game.draw.len(),
                        discard_top: game.discard.last().copied(),
                    });
                }
            }
        }
        snapshot
    }
}

impl Viewer {
    fn player(player_id: usize) -> Self {
        Self::Player {
            player_id,
            is_host: player_id == 0,
        }
    }
}

impl Player {
    fn new(name: String) -> Result<Self, Rejection> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 32 || name.chars().any(char::is_control) {
            return Err(Rejection::InvalidName);
        }
        Ok(Self {
            name: name.into(),
            token: Uuid::new_v4(),
        })
    }

    fn session(&self, id: usize) -> Session {
        Session {
            token: self.token,
            viewer: Viewer::player(id),
        }
    }
}

struct Cell {
    card: Card,
    revealed: bool,
}

struct Game {
    grids: Vec<[[Cell; COLUMNS]; ROWS]>,
    draw: Vec<Card>,
    discard: Vec<Card>,
    completed_turns: usize,
    turn: Turn,
}

enum Turn {
    ChoosePile,
    PlaceCard(Card),
    Finished(Vec<Score>),
}

#[derive(Clone, Serialize)]
struct Score {
    player_id: usize,
    card_total: u16,
    ascending_rows: u16,
    total: i16,
}

impl Game {
    fn deal(player_count: usize) -> Self {
        let mut draw: Vec<Card> = (0..12).flat_map(|_| 1..=10).collect();
        draw.shuffle(&mut rand::rng());
        let grids = (0..player_count)
            .map(|_| {
                std::array::from_fn(|_| {
                    std::array::from_fn(|_| Cell {
                        card: draw.pop().expect("deal fits in deck"),
                        revealed: false,
                    })
                })
            })
            .collect();
        let discard = vec![draw.pop().expect("deck has a starter discard")];
        Self {
            grids,
            draw,
            discard,
            completed_turns: 0,
            turn: Turn::ChoosePile,
        }
    }

    fn active_player(&self) -> usize {
        self.completed_turns % self.grids.len()
    }

    fn phase(&self) -> PhaseView {
        let active_player_id = self.active_player();
        let lap = self.completed_turns / self.grids.len() + 1;
        match &self.turn {
            Turn::ChoosePile => PhaseView::ChoosePile {
                active_player_id,
                lap,
            },
            Turn::PlaceCard(_) => PhaseView::PlaceCard {
                active_player_id,
                lap,
            },
            Turn::Finished(scores) => {
                let min_score = scores.iter().map(|score| score.total).min();
                let winners = scores
                    .iter()
                    .filter(|score| Some(score.total) == min_score)
                    .map(|score| score.player_id)
                    .collect();
                PhaseView::Finished {
                    scores: scores.clone(),
                    winners,
                }
            }
        }
    }

    fn grid_view(&self, player: usize) -> GridView {
        let grid = &self.grids[player];
        let finished = matches!(self.turn, Turn::Finished(_));
        std::array::from_fn(|row| {
            std::array::from_fn(|column| {
                let cell = &grid[row][column];
                (cell.revealed || finished).then_some(cell.card)
            })
        })
    }

    fn choose_pile(&mut self, source: Pile) -> Result<(), Rejection> {
        if !matches!(self.turn, Turn::ChoosePile) {
            return Err(Rejection::WrongPhase);
        }
        let card = match source {
            Pile::Draw => self.draw.pop(),
            Pile::Discard => self.discard.pop(),
        }
        .ok_or(Rejection::EmptyPile)?;
        self.turn = Turn::PlaceCard(card);
        Ok(())
    }

    fn place_card(&mut self, player: usize, row: usize, column: usize) -> Result<(), Rejection> {
        let Turn::PlaceCard(card) = self.turn else {
            return Err(Rejection::WrongPhase);
        };
        if player != self.active_player() {
            return Err(Rejection::NotYourTurn);
        }
        let cell = self.grids[player]
            .get_mut(row)
            .and_then(|row| row.get_mut(column))
            .ok_or(Rejection::InvalidPosition)?;
        if cell.revealed {
            return Err(Rejection::OccupiedPosition);
        }
        self.discard.push(std::mem::replace(&mut cell.card, card));
        cell.revealed = true;
        self.completed_turns += 1;

        if self.completed_turns == LAPS * self.grids.len() {
            self.turn = Turn::Finished(self.scores());
        } else {
            self.refill_draw_pile();
            self.turn = Turn::ChoosePile;
        }
        Ok(())
    }

    fn refill_draw_pile(&mut self) {
        if self.draw.is_empty() && self.discard.len() > 1 {
            let top = self.discard.pop().expect("discard has at least two cards");
            std::mem::swap(&mut self.draw, &mut self.discard);
            self.draw.shuffle(&mut rand::rng());
            self.discard.push(top);
        }
    }

    fn scores(&self) -> Vec<Score> {
        self.grids
            .iter()
            .enumerate()
            .map(|(player_id, grid)| {
                let card_total: u16 = grid.iter().flatten().map(|cell| u16::from(cell.card)).sum();
                let ascending_rows = grid
                    .iter()
                    .filter(|row| row.windows(2).all(|pair| pair[0].card < pair[1].card))
                    .count() as u16;
                Score {
                    player_id,
                    card_total,
                    ascending_rows,
                    total: card_total as i16 - 10 * ascending_rows as i16,
                }
            })
            .collect()
    }
}
