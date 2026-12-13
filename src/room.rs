use rand::seq::{IndexedRandom, SliceRandom};
use serde::{Deserialize, Serialize};
use tokio::sync::watch;
use uuid::Uuid;

#[cfg(test)]
mod tests;

const MAX_PLAYERS: usize = 8;
const ROWS: usize = 3;
const COLUMNS: usize = 4;
const SETUP_REVEALS: usize = 2;
const GAME_END_TOTAL: i32 = 100;
type Card = i8;
type Layout = [[Option<Cell>; COLUMNS]; ROWS];
type LayoutView = [[CellView; COLUMNS]; ROWS];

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
    RemovedPosition,
    OccupiedPosition,
    RevealLimit,
    MustExchange,
    EmptyPile,
    InvalidOrder,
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
    /// Seats the players in a new order, given as their current IDs.
    SetOrder { order: Vec<usize> },
    NextRound,
    EndGame,
    Rematch,
    BackToLobby,
    RevealCard { row: usize, column: usize },
    ChoosePile { source: Pile },
    PlaceCard { row: usize, column: usize },
    RejectCard { row: usize, column: usize },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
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
    /// The player left after the game ended. Their seat stays on the score pad until the host
    /// deals a rematch or reopens the lobby.
    left: bool,
}

#[derive(Serialize)]
struct PlayerView {
    id: usize,
    name: String,
    total: i32,
    layout: Option<LayoutView>,
    left: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum CellView {
    Hidden,
    Removed,
    #[serde(untagged)]
    Card(Card),
}

#[derive(Serialize)]
pub struct Snapshot {
    room_code: String,
    revision: u64,
    you: Viewer,
    players: Vec<PlayerView>,
    phase: PhaseView,
    pending_card: Option<Card>,
    piles: Option<PilesView>,
    rounds: Vec<RoundResult>,
    last_move: Option<LastMove>,
    /// A center screen is connected. Without one, players pick piles on their own devices.
    center_connected: bool,
}

impl Snapshot {
    pub fn is_for_center(&self) -> bool {
        matches!(self.you, Viewer::Pile)
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum PhaseView {
    Lobby,
    Setup {
        round: usize,
        waiting_for: Vec<usize>,
    },
    ChoosePile {
        round: usize,
        active_player_id: usize,
        final_turns: Option<FinalTurns>,
    },
    PlaceCard {
        round: usize,
        active_player_id: usize,
        final_turns: Option<FinalTurns>,
        source: Pile,
        /// The held card. Everyone at the table sees it while the player picks a position.
        card: Card,
    },
    RoundOver {
        round: usize,
        next_player_id: usize,
    },
    Finished {
        round: usize,
        winners: Vec<usize>,
        /// The host ended the game before a total reached 100.
        ended_early: bool,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum MoveKind {
    Exchange,
    Reject,
}

/// The most recent completed turn. Everything here is public: discarded cards land face up.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
struct LastMove {
    /// Counts completed turns in this game, so devices can tell moves apart.
    id: u64,
    player_id: usize,
    kind: MoveKind,
    source: Pile,
    row: usize,
    column: usize,
    /// The card face up at the position after the move, before any column removal.
    shown: Card,
    /// The card this move put on the discard pile: the replaced card, or the rejected draw.
    discarded: Card,
    /// The replaced card was face down until it was discarded.
    discarded_was_hidden: bool,
    /// Matching columns removed at the end of the move, in the order they were discarded.
    removed_columns: Vec<RemovedColumn>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
struct RemovedColumn {
    column: usize,
    card: Card,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
struct FinalTurns {
    finisher_id: usize,
    /// Final turns still to play, including the current one.
    remaining: usize,
}

#[derive(Serialize)]
struct PilesView {
    draw_count: usize,
    discard_top: Option<Card>,
}

pub struct Room {
    code: String,
    /// Players in turn order.
    players: Vec<Player>,
    /// The host keeps this role in any seat.
    host_token: Uuid,
    pile_token: Uuid,
    /// Open connections from center screens.
    center_connections: usize,
    game: Option<Game>,
    revision: watch::Sender<u64>,
    /// The host closed the room. Every session ends.
    closed: bool,
}

impl Room {
    pub fn new(code: String, host_name: String) -> Result<(Self, Session, Session), Rejection> {
        let host = Player::new(host_name)?;
        let host_token = host.token;
        let host_session = host.session(0, true);
        let pile_token = Uuid::new_v4();
        let pile_session = Session {
            token: pile_token,
            viewer: Viewer::Pile,
        };
        let (revision, _) = watch::channel(0);
        let room = Self {
            code,
            players: vec![host],
            host_token,
            pile_token,
            center_connections: 0,
            game: None,
            revision,
            closed: false,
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
        let session = player.session(self.players.len(), false);
        self.players.push(player);
        self.advance_revision();
        Ok(session)
    }

    /// A player other than the host gives up their seat in the lobby or after the game ended.
    pub fn leave(&mut self, token: Uuid) -> Result<(), Rejection> {
        let Viewer::Player {
            player_id,
            is_host: false,
        } = self.viewer(token)?
        else {
            return Err(Rejection::WrongRole);
        };
        match &self.game {
            None => {
                self.players.remove(player_id);
            }
            // The finished game still refers to every seat, so the seat is only marked.
            Some(game) if game.finished() => self.players[player_id].left = true,
            Some(_) => return Err(Rejection::WrongPhase),
        }
        self.advance_revision();
        Ok(())
    }

    /// Removes players who left the finished game before the next game or lobby.
    fn drop_departed_players(&mut self) {
        self.players.retain(|player| !player.left);
    }

    /// The host closes the room, which ends every session in it.
    pub fn close(&mut self, token: Uuid) -> Result<(), Rejection> {
        let Viewer::Player { is_host: true, .. } = self.viewer(token)? else {
            return Err(Rejection::WrongRole);
        };
        self.closed = true;
        self.advance_revision();
        Ok(())
    }

    /// Seats the players in a new order. The order around the table is the turn order.
    fn set_order(&mut self, order: &[usize]) -> Result<(), Rejection> {
        if self.game.is_some() {
            return Err(Rejection::WrongPhase);
        }
        let mut seats = order.to_vec();
        seats.sort_unstable();
        if !seats.into_iter().eq(0..self.players.len()) {
            return Err(Rejection::InvalidOrder);
        }
        let tokens: Vec<Uuid> = order.iter().map(|&id| self.players[id].token).collect();
        self.players
            .sort_by_key(|player| tokens.iter().position(|&token| token == player.token));
        Ok(())
    }

    pub fn center_connected(&mut self) {
        self.center_connections += 1;
        if self.center_connections == 1 {
            self.advance_revision();
        }
    }

    pub fn center_disconnected(&mut self) {
        self.center_connections -= 1;
        if self.center_connections == 0 {
            self.advance_revision();
        }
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
                self.game = Some(Game::new(self.players.len()));
            }
            (Action::SetOrder { order }, Viewer::Player { is_host: true, .. }) => {
                self.set_order(&order)?;
            }
            (Action::NextRound, Viewer::Player { is_host: true, .. }) => {
                self.game_mut()?.next_round()?;
            }
            (Action::EndGame, Viewer::Player { is_host: true, .. }) => {
                self.game_mut()?.end_early()?;
            }
            (Action::Rematch, Viewer::Player { is_host: true, .. }) => {
                if !self.game_mut()?.finished() {
                    return Err(Rejection::WrongPhase);
                }
                if self.players.iter().filter(|player| !player.left).count() < 2 {
                    return Err(Rejection::NeedPlayers);
                }
                self.drop_departed_players();
                self.game = Some(Game::new(self.players.len()));
            }
            (Action::BackToLobby, Viewer::Player { is_host: true, .. }) => {
                if !self.game_mut()?.finished() {
                    return Err(Rejection::WrongPhase);
                }
                self.drop_departed_players();
                self.game = None;
            }
            (Action::RevealCard { row, column }, Viewer::Player { player_id, .. }) => {
                self.game_mut()?.reveal_setup_card(player_id, row, column)?;
            }
            (Action::ChoosePile { source }, viewer) => {
                let game = self.game_mut()?;
                // The center screen serves whoever is up. A player only picks for themselves.
                if let Viewer::Player { player_id, .. } = viewer
                    && matches!(game.step, Step::ChoosePile)
                    && player_id != game.active
                {
                    return Err(Rejection::NotYourTurn);
                }
                game.choose_pile(source)?;
            }
            (Action::PlaceCard { row, column }, Viewer::Player { player_id, .. }) => {
                self.game_mut()?.exchange(player_id, row, column)?;
            }
            (Action::RejectCard { row, column }, Viewer::Player { player_id, .. }) => {
                self.game_mut()?.reject(player_id, row, column)?;
            }
            _ => return Err(Rejection::WrongRole),
        }

        self.advance_revision();
        // The command may have moved this player to another seat.
        self.snapshot(token)
    }

    fn game_mut(&mut self) -> Result<&mut Game, Rejection> {
        self.game.as_mut().ok_or(Rejection::WrongPhase)
    }

    fn advance_revision(&self) {
        self.revision.send_modify(|revision| *revision += 1);
    }

    fn viewer(&self, token: Uuid) -> Result<Viewer, Rejection> {
        if self.closed {
            return Err(Rejection::RoomNotFound);
        }
        if token == self.pile_token {
            return Ok(Viewer::Pile);
        }
        self.players
            .iter()
            .position(|player| player.token == token && !player.left)
            .map(|player_id| self.player_viewer(player_id))
            .ok_or(Rejection::Unauthorized)
    }

    fn player_viewer(&self, player_id: usize) -> Viewer {
        Viewer::Player {
            player_id,
            is_host: self.players[player_id].token == self.host_token,
        }
    }

    fn view(&self, viewer: Viewer) -> Snapshot {
        let game = self.game.as_ref();
        let players = self
            .players
            .iter()
            .enumerate()
            .map(|(id, player)| PlayerView {
                id,
                name: player.name.clone(),
                total: game.map_or(0, |game| game.totals[id]),
                layout: game.map(|game| game.layout_view(id)),
                left: player.left,
            })
            .collect();
        let pending_card = match (game, viewer) {
            (Some(game), Viewer::Player { player_id, .. }) if player_id == game.active => {
                game.held_card().map(|(card, _)| card)
            }
            _ => None,
        };
        Snapshot {
            room_code: self.code.clone(),
            revision: *self.revision.borrow(),
            you: viewer,
            players,
            phase: game.map_or(PhaseView::Lobby, Game::phase),
            pending_card,
            piles: game.map(|game| PilesView {
                draw_count: game.draw.len(),
                discard_top: game.discard.last().copied(),
            }),
            rounds: game.map_or_else(Vec::new, |game| game.history.clone()),
            last_move: game.and_then(|game| game.last_move.clone()),
            center_connected: self.center_connections > 0,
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
            left: false,
        })
    }

    fn session(&self, player_id: usize, is_host: bool) -> Session {
        Session {
            token: self.token,
            viewer: Viewer::Player { player_id, is_host },
        }
    }
}

/// The full deck: 150 cards from −2 through 12.
fn deck() -> Vec<Card> {
    (-2..=12)
        .flat_map(|value| {
            let copies = match value {
                -2 => 5,
                0 => 15,
                _ => 10,
            };
            std::iter::repeat_n(value, copies)
        })
        .collect()
}

#[derive(Clone, Copy, Debug)]
struct Cell {
    card: Card,
    face_up: bool,
}

#[derive(Clone, Debug, Serialize)]
struct RoundResult {
    round: usize,
    finisher_id: usize,
    scores: Vec<RoundScore>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
struct RoundScore {
    player_id: usize,
    /// Sum of the cards left in the layout after the final reveal and column removal.
    card_total: i32,
    /// The finisher's positive sum was doubled because they were not strictly lowest.
    doubled: bool,
    /// Points recorded for this round.
    score: i32,
    /// Cumulative total after this round.
    total: i32,
}

enum Step {
    /// Every player reveals two cards of their choice.
    Setup,
    ChoosePile,
    Holding { card: Card, source: Pile },
    /// The round is scored; `history` holds its result.
    Over,
}

struct Game {
    round: usize,
    layouts: Vec<Layout>,
    draw: Vec<Card>,
    discard: Vec<Card>,
    /// Who opens play after setup. `None` lets the highest revealed pair decide.
    starter: Option<usize>,
    active: usize,
    final_turns: Option<FinalTurns>,
    step: Step,
    totals: Vec<i32>,
    history: Vec<RoundResult>,
    moves: u64,
    last_move: Option<LastMove>,
    ended_early: bool,
}

impl Game {
    fn new(player_count: usize) -> Self {
        let mut game = Self {
            round: 0,
            layouts: Vec::new(),
            draw: Vec::new(),
            discard: Vec::new(),
            starter: None,
            active: 0,
            final_turns: None,
            step: Step::Over,
            totals: vec![0; player_count],
            history: Vec::new(),
            moves: 0,
            last_move: None,
            ended_early: false,
        };
        game.deal(None);
        game
    }

    fn player_count(&self) -> usize {
        self.totals.len()
    }

    fn deal(&mut self, starter: Option<usize>) {
        let mut draw = deck();
        draw.shuffle(&mut rand::rng());
        self.layouts = (0..self.player_count())
            .map(|_| {
                std::array::from_fn(|_| {
                    std::array::from_fn(|_| {
                        Some(Cell {
                            card: draw.pop().expect("deal fits in deck"),
                            face_up: false,
                        })
                    })
                })
            })
            .collect();
        self.discard = vec![draw.pop().expect("deck has a starter discard")];
        self.draw = draw;
        self.round += 1;
        self.starter = starter;
        self.active = starter.unwrap_or(0);
        self.final_turns = None;
        self.last_move = None;
        self.step = Step::Setup;
    }

    fn next_round(&mut self) -> Result<(), Rejection> {
        if !matches!(self.step, Step::Over) || self.finished() {
            return Err(Rejection::WrongPhase);
        }
        let finisher = self.history.last().expect("a scored round").finisher_id;
        self.deal(Some(finisher));
        Ok(())
    }

    fn finished(&self) -> bool {
        matches!(self.step, Step::Over)
            && (self.ended_early || self.totals.iter().any(|&total| total >= GAME_END_TOTAL))
    }

    /// End the game now. Completed rounds count; the current round is not scored.
    fn end_early(&mut self) -> Result<(), Rejection> {
        if self.finished() {
            return Err(Rejection::WrongPhase);
        }
        self.ended_early = true;
        self.step = Step::Over;
        Ok(())
    }

    fn held_card(&self) -> Option<(Card, Pile)> {
        match self.step {
            Step::Holding { card, source } => Some((card, source)),
            _ => None,
        }
    }

    fn phase(&self) -> PhaseView {
        let round = self.round;
        let active_player_id = self.active;
        let final_turns = self.final_turns;
        match self.step {
            Step::Setup => PhaseView::Setup {
                round,
                waiting_for: (0..self.player_count())
                    .filter(|&player| face_up_count(&self.layouts[player]) < SETUP_REVEALS)
                    .collect(),
            },
            Step::ChoosePile => PhaseView::ChoosePile {
                round,
                active_player_id,
                final_turns,
            },
            Step::Holding { card, source } => PhaseView::PlaceCard {
                round,
                active_player_id,
                final_turns,
                source,
                card,
            },
            Step::Over if self.finished() => {
                let lowest = self.totals.iter().min();
                PhaseView::Finished {
                    round,
                    ended_early: self.ended_early,
                    winners: (0..self.player_count())
                        .filter(|&player| Some(&self.totals[player]) == lowest)
                        .collect(),
                }
            }
            Step::Over => PhaseView::RoundOver {
                round,
                next_player_id: self.history.last().expect("a scored round").finisher_id,
            },
        }
    }

    fn layout_view(&self, player: usize) -> LayoutView {
        self.layouts[player].map(|row| {
            row.map(|cell| match cell {
                None => CellView::Removed,
                Some(Cell { face_up: false, .. }) => CellView::Hidden,
                Some(Cell { card, .. }) => CellView::Card(card),
            })
        })
    }

    fn cell_mut(
        &mut self,
        player: usize,
        row: usize,
        column: usize,
    ) -> Result<&mut Cell, Rejection> {
        self.layouts[player]
            .get_mut(row)
            .and_then(|row| row.get_mut(column))
            .ok_or(Rejection::InvalidPosition)?
            .as_mut()
            .ok_or(Rejection::RemovedPosition)
    }

    fn reveal_setup_card(
        &mut self,
        player: usize,
        row: usize,
        column: usize,
    ) -> Result<(), Rejection> {
        if !matches!(self.step, Step::Setup) {
            return Err(Rejection::WrongPhase);
        }
        if face_up_count(&self.layouts[player]) >= SETUP_REVEALS {
            return Err(Rejection::RevealLimit);
        }
        let cell = self.cell_mut(player, row, column)?;
        if cell.face_up {
            return Err(Rejection::OccupiedPosition);
        }
        cell.face_up = true;

        if self
            .layouts
            .iter()
            .all(|layout| face_up_count(layout) == SETUP_REVEALS)
        {
            self.active = self.starter.unwrap_or_else(|| self.highest_revealed_pair());
            self.step = Step::ChoosePile;
        }
        Ok(())
    }

    /// The first round starts with the highest sum of revealed cards; ties are drawn at random.
    fn highest_revealed_pair(&self) -> usize {
        let sums: Vec<i32> = self.layouts.iter().map(face_up_sum).collect();
        let highest = sums.iter().max().copied();
        let tied: Vec<usize> = (0..sums.len())
            .filter(|&player| Some(sums[player]) == highest)
            .collect();
        *tied.choose(&mut rand::rng()).expect("at least one player")
    }

    fn choose_pile(&mut self, source: Pile) -> Result<(), Rejection> {
        if !matches!(self.step, Step::ChoosePile) {
            return Err(Rejection::WrongPhase);
        }
        let card = match source {
            Pile::Draw => self.draw.pop(),
            Pile::Discard => self.discard.pop(),
        }
        .ok_or(Rejection::EmptyPile)?;
        self.step = Step::Holding { card, source };
        Ok(())
    }

    fn holding_for(&self, player: usize) -> Result<(Card, Pile), Rejection> {
        let held = self.held_card().ok_or(Rejection::WrongPhase)?;
        if player != self.active {
            return Err(Rejection::NotYourTurn);
        }
        Ok(held)
    }

    /// Replace any card in the layout with the held card, face up.
    fn exchange(&mut self, player: usize, row: usize, column: usize) -> Result<(), Rejection> {
        let (card, source) = self.holding_for(player)?;
        let cell = self.cell_mut(player, row, column)?;
        let replaced = std::mem::replace(cell, Cell { card, face_up: true });
        self.discard.push(replaced.card);
        self.end_turn(LastMove {
            id: 0,
            player_id: player,
            kind: MoveKind::Exchange,
            source,
            row,
            column,
            shown: card,
            discarded: replaced.card,
            discarded_was_hidden: !replaced.face_up,
            removed_columns: Vec::new(),
        });
        Ok(())
    }

    /// Discard a card drawn from the draw pile and reveal one hidden card instead.
    fn reject(&mut self, player: usize, row: usize, column: usize) -> Result<(), Rejection> {
        let (card, source) = self.holding_for(player)?;
        if source == Pile::Discard {
            return Err(Rejection::MustExchange);
        }
        let cell = self.cell_mut(player, row, column)?;
        if cell.face_up {
            return Err(Rejection::OccupiedPosition);
        }
        cell.face_up = true;
        let shown = cell.card;
        self.discard.push(card);
        self.end_turn(LastMove {
            id: 0,
            player_id: player,
            kind: MoveKind::Reject,
            source,
            row,
            column,
            shown,
            discarded: card,
            discarded_was_hidden: false,
            removed_columns: Vec::new(),
        });
        Ok(())
    }

    fn end_turn(&mut self, mut last_move: LastMove) {
        let player = self.active;
        last_move.removed_columns =
            remove_matching_columns(&mut self.layouts[player], &mut self.discard);
        self.moves += 1;
        last_move.id = self.moves;
        self.last_move = Some(last_move);

        match &mut self.final_turns {
            Some(final_turns) => final_turns.remaining -= 1,
            None if hidden_count(&self.layouts[player]) == 0 => {
                self.final_turns = Some(FinalTurns {
                    finisher_id: player,
                    remaining: self.player_count() - 1,
                });
            }
            None => {}
        }
        if self.final_turns.is_some_and(|final_turns| final_turns.remaining == 0) {
            self.score_round();
            return;
        }

        self.refill_draw_pile();
        self.active = (player + 1) % self.player_count();
        self.step = Step::ChoosePile;
    }

    /// Keep the top discard face up and shuffle the rest into a new draw pile.
    fn refill_draw_pile(&mut self) {
        if self.draw.is_empty() && self.discard.len() > 1 {
            let top = self.discard.pop().expect("discard has at least two cards");
            std::mem::swap(&mut self.draw, &mut self.discard);
            self.draw.shuffle(&mut rand::rng());
            self.discard.push(top);
        }
    }

    fn score_round(&mut self) {
        let finisher = self.final_turns.expect("the round has a finisher").finisher_id;
        for layout in &mut self.layouts {
            for cell in layout.iter_mut().flatten().flatten() {
                cell.face_up = true;
            }
            remove_matching_columns(layout, &mut self.discard);
        }

        let sums: Vec<i32> = self.layouts.iter().map(face_up_sum).collect();
        let doubled = sums[finisher] > 0
            && (0..sums.len()).any(|player| player != finisher && sums[player] <= sums[finisher]);
        let scores = sums
            .iter()
            .enumerate()
            .map(|(player_id, &card_total)| {
                let doubled = doubled && player_id == finisher;
                let score = if doubled { 2 * card_total } else { card_total };
                self.totals[player_id] += score;
                RoundScore {
                    player_id,
                    card_total,
                    doubled,
                    score,
                    total: self.totals[player_id],
                }
            })
            .collect();
        self.history.push(RoundResult {
            round: self.round,
            finisher_id: finisher,
            scores,
        });
        self.step = Step::Over;
    }
}

fn cells(layout: &Layout) -> impl Iterator<Item = &Cell> {
    layout.iter().flatten().flatten()
}

fn face_up_count(layout: &Layout) -> usize {
    cells(layout).filter(|cell| cell.face_up).count()
}

fn hidden_count(layout: &Layout) -> usize {
    cells(layout).filter(|cell| !cell.face_up).count()
}

fn face_up_sum(layout: &Layout) -> i32 {
    cells(layout)
        .filter(|cell| cell.face_up)
        .map(|cell| i32::from(cell.card))
        .sum()
}

/// Discard every column whose three cards are face up and equal.
/// The triplet lands on top of the discard pile, after any card the turn already discarded.
fn remove_matching_columns(layout: &mut Layout, discard: &mut Vec<Card>) -> Vec<RemovedColumn> {
    let mut removed = Vec::new();
    for column in 0..COLUMNS {
        let cards: Option<Vec<Card>> = (0..ROWS)
            .map(|row| {
                layout[row][column]
                    .filter(|cell| cell.face_up)
                    .map(|cell| cell.card)
            })
            .collect();
        if let Some(cards) = cards
            && cards.windows(2).all(|pair| pair[0] == pair[1])
        {
            removed.push(RemovedColumn {
                column,
                card: cards[0],
            });
            discard.extend(cards);
            for row in layout.iter_mut() {
                row[column] = None;
            }
        }
    }
    removed
}
