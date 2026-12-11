use super::{
    COLUMNS, Card, Cell, CellView, FinalTurns, Game, LastMove, Layout, MoveKind, PhaseView, Pile,
    ROWS, Rejection, RemovedColumn, RoundScore, Step, deck,
};

/// A layout with every card face up except the listed positions.
fn layout(rows: [[Card; COLUMNS]; ROWS], hidden: &[(usize, usize)]) -> Layout {
    let mut layout: Layout = rows.map(|row| {
        row.map(|card| {
            Some(Cell {
                card,
                face_up: true,
            })
        })
    });
    for &(row, column) in hidden {
        layout[row][column].as_mut().unwrap().face_up = false;
    }
    layout
}

/// Every position except the first row is hidden.
fn mostly_hidden(rows: [[Card; COLUMNS]; ROWS]) -> Layout {
    let hidden: Vec<_> = (1..ROWS)
        .flat_map(|row| (0..COLUMNS).map(move |column| (row, column)))
        .collect();
    layout(rows, &hidden)
}

/// A game past setup, with `active` about to choose a pile.
fn playing(players: usize, active: usize) -> Game {
    let mut game = Game::new(players);
    game.step = Step::ChoosePile;
    game.active = active;
    game
}

fn take(game: &mut Game, source: Pile, card: Card) {
    match source {
        Pile::Draw => game.draw.push(card),
        Pile::Discard => game.discard.push(card),
    }
    game.choose_pile(source).unwrap();
}

fn hidden_positions(game: &Game, player: usize) -> Vec<(usize, usize)> {
    (0..ROWS)
        .flat_map(|row| (0..COLUMNS).map(move |column| (row, column)))
        .filter(|&(row, column)| game.layout_view(player)[row][column] == CellView::Hidden)
        .collect()
}

#[test]
fn the_deck_has_150_cards_from_minus_two_to_twelve() {
    let deck = deck();
    assert_eq!(deck.len(), 150);
    let count = |value| deck.iter().filter(|&&card| card == value).count();
    assert_eq!(count(-2), 5);
    assert_eq!(count(-1), 10);
    assert_eq!(count(0), 15);
    for value in 1..=12 {
        assert_eq!(count(value), 10);
    }
}

#[test]
fn deal_accounts_for_every_card_at_all_table_sizes() {
    for players in 2..=8 {
        let game = Game::new(players);
        assert_eq!(game.layouts.len(), players);
        assert_eq!(game.draw.len(), 150 - 12 * players - 1);
        assert_eq!(game.discard.len(), 1);
        assert!(matches!(game.step, Step::Setup));
        assert!(
            game.layouts
                .iter()
                .flat_map(|layout| layout.iter().flatten())
                .all(|cell| cell.is_some_and(|cell| !cell.face_up))
        );

        let mut cards: Vec<Card> = game
            .layouts
            .iter()
            .flat_map(|layout| layout.iter().flatten().flatten().map(|cell| cell.card))
            .chain(game.draw.iter().copied())
            .chain(game.discard.iter().copied())
            .collect();
        cards.sort_unstable();
        let mut expected = deck();
        expected.sort_unstable();
        assert_eq!(cards, expected);
    }
}

#[test]
fn setup_reveals_exactly_two_cards_then_the_highest_pair_starts() {
    let mut game = Game::new(3);
    game.layouts[0] = mostly_hidden([[11, -1, 0, 0], [0; 4], [0; 4]]);
    game.layouts[1] = mostly_hidden([[5, 4, 12, 12], [0; 4], [0; 4]]);
    game.layouts[2] = mostly_hidden([[1, 1, 0, 0], [0; 4], [0; 4]]);
    for layout in &mut game.layouts {
        for cell in layout.iter_mut().flatten().flatten() {
            cell.face_up = false;
        }
    }
    assert_eq!(
        game.choose_pile(Pile::Draw),
        Err(Rejection::WrongPhase),
        "nobody plays before setup ends"
    );

    for player in 0..3 {
        game.reveal_setup_card(player, 0, 0).unwrap();
    }
    assert_eq!(
        game.reveal_setup_card(1, 0, 0),
        Err(Rejection::OccupiedPosition)
    );
    assert_eq!(
        game.reveal_setup_card(1, 3, 0),
        Err(Rejection::InvalidPosition)
    );
    game.reveal_setup_card(0, 0, 1).unwrap();
    assert_eq!(
        game.reveal_setup_card(0, 0, 2),
        Err(Rejection::RevealLimit)
    );
    game.reveal_setup_card(1, 0, 1).unwrap();
    assert_eq!(
        game.phase(),
        PhaseView::Setup {
            round: 1,
            waiting_for: vec![2]
        }
    );

    game.reveal_setup_card(2, 0, 1).unwrap();
    // 11 + −1 = 10 starts ahead of 5 + 4 = 9.
    assert_eq!(
        game.phase(),
        PhaseView::ChoosePile {
            round: 1,
            active_player_id: 0,
            final_turns: None
        }
    );
    assert_eq!(
        game.reveal_setup_card(0, 1, 1),
        Err(Rejection::WrongPhase)
    );
}

#[test]
fn a_tied_starting_sum_is_drawn_at_random_among_the_tied_players() {
    let mut starters = [0; 3];
    for _ in 0..200 {
        let mut game = Game::new(3);
        game.layouts[0] = layout([[6, 6, 0, 0], [0; 4], [0; 4]], &[]);
        game.layouts[1] = layout([[1, 1, 0, 0], [0; 4], [0; 4]], &[]);
        game.layouts[2] = layout([[12, 0, 0, 0], [0; 4], [0; 4]], &[]);
        starters[game.highest_revealed_pair()] += 1;
    }
    assert_eq!(starters[1], 0);
    assert!(starters[0] > 0 && starters[2] > 0, "{starters:?}");
}

#[test]
fn a_discard_pile_card_must_be_exchanged_into_any_position() {
    let mut game = playing(2, 0);
    game.layouts[0] = mostly_hidden([[12, 3, 4, 5], [6, 7, 8, 9], [10, 11, 1, 2]]);
    game.discard = vec![4];

    take(&mut game, Pile::Discard, 9);
    assert_eq!(
        game.phase(),
        PhaseView::PlaceCard {
            round: 1,
            active_player_id: 0,
            final_turns: None,
            source: Pile::Discard,
            card: 9
        }
    );
    assert_eq!(game.reject(0, 1, 0), Err(Rejection::MustExchange));
    assert_eq!(game.exchange(1, 0, 0), Err(Rejection::NotYourTurn));

    // Replacing a visible card is legal and leaves the hidden count unchanged.
    game.exchange(0, 0, 0).unwrap();
    assert_eq!(game.layout_view(0)[0][0], CellView::Card(9));
    assert_eq!(hidden_positions(&game, 0).len(), 8);
    let last_move = game.last_move.clone().unwrap();
    assert_eq!(
        (last_move.source, last_move.discarded, last_move.discarded_was_hidden),
        (Pile::Discard, 12, false)
    );
    assert_eq!(game.discard, [4, 12]);
    assert_eq!(game.active, 1);
    assert!(matches!(game.step, Step::ChoosePile));
}

#[test]
fn a_drawn_card_can_replace_a_hidden_card_without_an_extra_reveal() {
    let mut game = playing(2, 0);
    game.layouts[0] = mostly_hidden([[12, 3, 4, 5], [6, 7, 8, 9], [10, 11, 1, 2]]);
    game.discard = vec![4];

    take(&mut game, Pile::Draw, -2);
    assert!(matches!(
        game.phase(),
        PhaseView::PlaceCard {
            source: Pile::Draw,
            card: -2,
            ..
        }
    ));
    game.exchange(0, 2, 3).unwrap();
    assert_eq!(game.layout_view(0)[2][3], CellView::Card(-2));
    assert_eq!(hidden_positions(&game, 0).len(), 7);
    assert_eq!(game.discard, [4, 2]);
}

#[test]
fn rejecting_a_drawn_card_reveals_a_hidden_card() {
    let mut game = playing(2, 0);
    game.layouts[0] = mostly_hidden([[12, 3, 4, 5], [6, 7, 8, 9], [10, 11, 1, 2]]);
    game.discard = vec![4];

    take(&mut game, Pile::Draw, 9);
    assert_eq!(game.reject(0, 0, 0), Err(Rejection::OccupiedPosition));
    assert_eq!(game.reject(0, 0, 4), Err(Rejection::InvalidPosition));
    game.reject(0, 1, 2).unwrap();
    assert_eq!(game.layout_view(0)[1][2], CellView::Card(8));
    assert_eq!(
        game.last_move,
        Some(LastMove {
            id: 1,
            player_id: 0,
            kind: MoveKind::Reject,
            source: Pile::Draw,
            row: 1,
            column: 2,
            shown: 8,
            discarded: 9,
            discarded_was_hidden: false,
            removed_columns: Vec::new(),
        })
    );
    assert_eq!(game.layout_view(0)[0][0], CellView::Card(12));
    assert_eq!(game.discard, [4, 9]);
    assert_eq!(game.active, 1);
}

#[test]
fn an_exchange_that_completes_a_column_discards_the_replaced_card_first() {
    let mut game = playing(2, 0);
    game.layouts[0] = layout(
        [[8, 1, 2, 3], [8, 4, 5, 6], [5, 7, 9, 10]],
        &[(2, 0), (2, 1), (2, 2), (2, 3)],
    );
    game.discard = vec![11];

    take(&mut game, Pile::Draw, 8);
    game.exchange(0, 2, 0).unwrap();
    assert_eq!(game.discard, [11, 5, 8, 8, 8]);
    assert_eq!(
        game.last_move,
        Some(LastMove {
            id: 1,
            player_id: 0,
            kind: MoveKind::Exchange,
            source: Pile::Draw,
            row: 2,
            column: 0,
            shown: 8,
            discarded: 5,
            discarded_was_hidden: true,
            removed_columns: vec![RemovedColumn { column: 0, card: 8 }],
        })
    );
    let view = game.layout_view(0);
    assert!((0..ROWS).all(|row| view[row][0] == CellView::Removed));
    assert_eq!(view[0][1], CellView::Card(1));

    // The next player can take the top 8 normally; removed positions stay empty.
    game.choose_pile(Pile::Discard).unwrap();
    assert!(matches!(game.step, Step::Holding { card: 8, .. }));
    assert_eq!(game.discard, [11, 5, 8, 8]);
    game.exchange(1, 1, 0).unwrap();
    take(&mut game, Pile::Draw, 3);
    assert_eq!(game.exchange(0, 0, 0), Err(Rejection::RemovedPosition));
    assert_eq!(game.reject(0, 1, 0), Err(Rejection::RemovedPosition));
}

#[test]
fn a_revealed_triplet_is_removed_even_when_negative() {
    let mut game = playing(2, 0);
    game.layouts[0] = layout(
        [[1, -1, 2, 3], [4, -1, 5, 6], [7, -1, 9, 10]],
        &[(2, 1), (2, 2), (2, 3)],
    );
    game.discard = vec![11];

    take(&mut game, Pile::Draw, 0);
    game.reject(0, 2, 1).unwrap();
    assert_eq!(game.discard, [11, 0, -1, -1, -1]);
    assert!((0..ROWS).all(|row| game.layout_view(0)[row][1] == CellView::Removed));
}

#[test]
fn rows_and_hidden_equal_cards_do_not_count_as_matches() {
    let mut game = playing(2, 0);
    game.layouts[0] = layout(
        [[5, 5, 5, 5], [5, 2, 3, 4], [5, 6, 7, 8]],
        &[(2, 0), (2, 1), (2, 2), (2, 3)],
    );
    game.discard = vec![11];

    take(&mut game, Pile::Draw, 1);
    game.exchange(0, 0, 3).unwrap();
    let view = game.layout_view(0);
    assert_eq!(view[0], [5, 5, 5, 1].map(CellView::Card));
    assert_eq!(view[2][0], CellView::Hidden);
}

#[test]
fn the_finisher_triggers_one_final_turn_for_everyone_else() {
    // Seats A, B, C, D play clockwise; C reveals their last card.
    let mut game = playing(4, 2);
    for player in 0..4 {
        game.layouts[player] = layout(
            [[1, 2, 3, 4], [5, 6, 7, 8], [-1, 0, -2, 1]],
            &[(2, 2), (2, 3)],
        );
    }
    game.layouts[2] = layout([[1, 2, 3, 4], [5, 6, 7, 8], [-1, 0, -2, 1]], &[(2, 3)]);
    game.layouts[3] = layout([[1, 2, 3, 4], [5, 6, 7, 8], [-1, 0, -2, 1]], &[(2, 2)]);
    game.discard = vec![0];

    take(&mut game, Pile::Draw, 0);
    game.reject(2, 2, 3).unwrap();
    let final_turns = |remaining| {
        Some(FinalTurns {
            finisher_id: 2,
            remaining,
        })
    };
    assert_eq!(
        game.phase(),
        PhaseView::ChoosePile {
            round: 1,
            active_player_id: 3,
            final_turns: final_turns(3)
        }
    );

    // D also reveals everything; this neither restarts the sequence nor changes the finisher.
    take(&mut game, Pile::Draw, 0);
    game.exchange(3, 2, 2).unwrap();
    take(&mut game, Pile::Draw, 0);
    assert_eq!(game.exchange(3, 2, 3), Err(Rejection::NotYourTurn));
    game.exchange(0, 0, 0).unwrap();
    assert_eq!(
        game.phase(),
        PhaseView::ChoosePile {
            round: 1,
            active_player_id: 1,
            final_turns: final_turns(1)
        }
    );
    take(&mut game, Pile::Discard, 0);
    game.exchange(1, 0, 0).unwrap();

    // C does not play again: the round is scored.
    assert_eq!(
        game.phase(),
        PhaseView::RoundOver {
            round: 1,
            next_player_id: 2
        }
    );
    assert_eq!(game.choose_pile(Pile::Draw), Err(Rejection::WrongPhase));
    let result = game.history.last().unwrap();
    assert_eq!(result.finisher_id, 2);
    assert!(
        (0..4).all(|player| hidden_positions(&game, player).is_empty()),
        "the final reveal turns over every card"
    );
}

#[test]
fn the_final_reveal_removes_columns_before_scoring() {
    let mut game = playing(2, 0);
    game.layouts[0] = layout([[5, 1, 2, 3], [0, 1, 2, 3], [0, 6, 2, 4]], &[(2, 2)]);
    game.layouts[1] = layout(
        [[7, 1, 1, 1], [7, 1, 1, 1], [7, 1, 1, 1]],
        &[(2, 0), (2, 1), (2, 2), (2, 3)],
    );
    game.discard = vec![0];

    take(&mut game, Pile::Draw, 12);
    game.reject(0, 2, 2).unwrap();
    take(&mut game, Pile::Draw, 12);
    game.reject(1, 2, 3).unwrap();

    // Player 0 finished by completing column 2 and keeps 23 points; player 1's remaining
    // columns all match at the final reveal, so player 1 is lower and player 0 is doubled.
    assert!((0..ROWS).all(|row| game.layout_view(0)[row][2] == CellView::Removed));
    assert_eq!(game.layout_view(1), [[CellView::Removed; 4]; 3]);
    assert_eq!(
        game.history.last().unwrap().scores,
        [
            RoundScore {
                player_id: 0,
                card_total: 23,
                doubled: true,
                score: 46,
                total: 46,
            },
            RoundScore {
                player_id: 1,
                card_total: 0,
                doubled: false,
                score: 0,
                total: 0,
            },
        ]
    );
}

/// Scores a round with these layout sums. Player 0 is the finisher.
fn score_with_sums(previous: [i32; 3], sums: [i32; 3]) -> Vec<RoundScore> {
    let mut game = playing(3, 0);
    game.totals = previous.to_vec();
    for (layout, sum) in game.layouts.iter_mut().zip(sums) {
        // Spread the sum without forming a matching column.
        let rest = sum - 1 - 2 - 3;
        let rest = Card::try_from(rest).unwrap();
        *layout = layout_with([[1, 2, 3, rest], [0; 4], [0; 4]]);
    }
    game.final_turns = Some(FinalTurns {
        finisher_id: 0,
        remaining: 0,
    });
    game.score_round();
    game.history.pop().unwrap().scores
}

fn layout_with(rows: [[Card; COLUMNS]; ROWS]) -> Layout {
    let mut layout = layout(rows, &[]);
    // Drop the empty rows so that zeros cannot form a column.
    for row in 1..ROWS {
        for column in 0..COLUMNS {
            layout[row][column] = None;
        }
    }
    layout
}

#[test]
fn only_a_finisher_who_is_not_strictly_lowest_has_a_positive_sum_doubled() {
    let examples = [
        ([7, 9, 14], 7, false),
        ([7, 5, 14], 14, true),
        ([7, 7, 14], 14, true),
        ([0, -3, 8], 0, false),
        ([-2, -4, 8], -2, false),
    ];
    for (sums, recorded, doubled) in examples {
        let scores = score_with_sums([0; 3], sums);
        assert_eq!(scores[0].card_total, sums[0]);
        assert_eq!((scores[0].score, scores[0].doubled), (recorded, doubled), "{sums:?}");
        // Other players are never doubled.
        assert_eq!(scores[1].score, sums[1]);
        assert_eq!(scores[2].score, sums[2]);
    }

    let scores = score_with_sums([43, 0, 0], [7, 5, 14]);
    assert_eq!(scores[0].total, 57);
    let scores = score_with_sums([43, 0, 0], [-2, 5, 14]);
    assert_eq!(scores[0].total, 41);
}

#[test]
fn the_previous_finisher_starts_the_next_round_after_setup() {
    let mut game = playing(3, 0);
    game.totals = vec![10, 20, 30];
    for layout in &mut game.layouts {
        *layout = layout_with([[1, 2, 3, 4], [0; 4], [0; 4]]);
    }
    game.final_turns = Some(FinalTurns {
        finisher_id: 1,
        remaining: 0,
    });
    game.score_round();
    assert!(!game.finished());
    let PhaseView::RoundOver { next_player_id, .. } = game.phase() else {
        panic!("expected the round to be over");
    };
    assert_eq!(next_player_id, 1);
    let totals = game.totals.clone();

    game.last_move = game.last_move.take().or(Some(LastMove {
        id: 9,
        player_id: 0,
        kind: MoveKind::Reject,
        source: Pile::Draw,
        row: 0,
        column: 0,
        shown: 1,
        discarded: 2,
        discarded_was_hidden: false,
        removed_columns: Vec::new(),
    }));
    game.next_round().unwrap();
    assert_eq!(game.last_move, None, "a new deal has no last move");
    assert_eq!(game.next_round(), Err(Rejection::WrongPhase));
    assert_eq!(game.round, 2);
    assert_eq!(game.totals, totals, "cumulative scores carry over");
    assert_eq!(game.draw.len(), 150 - 36 - 1);
    assert!(matches!(game.step, Step::Setup));
    for player in 0..3 {
        let hidden = hidden_positions(&game, player);
        assert_eq!(hidden.len(), 12);
        game.reveal_setup_card(player, 0, 0).unwrap();
        game.reveal_setup_card(player, 1, 0).unwrap();
    }
    assert_eq!(game.active, 1);
}

#[test]
fn the_game_ends_when_a_recorded_total_reaches_100_and_the_lowest_total_wins() {
    let mut game = playing(3, 0);
    game.totals = vec![90, 40, 40];
    game.layouts[0] = layout_with([[1, 2, 3, 4], [0; 4], [0; 4]]);
    game.layouts[1] = layout_with([[5, 5, 6, 8], [0; 4], [0; 4]]);
    game.layouts[2] = layout_with([[1, 6, 8, 9], [0; 4], [0; 4]]);
    game.final_turns = Some(FinalTurns {
        finisher_id: 0,
        remaining: 0,
    });
    game.score_round();

    // Player 0 scores 10 and is strictly lowest: 90 + 10 reaches 100 exactly.
    assert_eq!(game.totals, [100, 64, 64]);
    assert!(game.finished());
    assert_eq!(
        game.phase(),
        PhaseView::Finished {
            round: 1,
            winners: vec![1, 2],
            ended_early: false
        }
    );
    assert_eq!(game.next_round(), Err(Rejection::WrongPhase));
}

#[test]
fn refilling_draw_pile_preserves_the_latest_discard() {
    let mut game = playing(2, 0);
    game.layouts[0] = mostly_hidden([[10, 1, 2, 3], [0; 4], [0; 4]]);
    game.draw = vec![7];
    game.discard = vec![3, 4, 9];

    game.choose_pile(Pile::Draw).unwrap();
    assert!(game.draw.is_empty());
    game.exchange(0, 0, 0).unwrap();

    let mut recycled = game.draw.clone();
    recycled.sort_unstable();
    assert_eq!(recycled, [3, 4, 9]);
    assert_eq!(game.discard, [10]);
    assert_eq!(game.layout_view(0)[0][0], CellView::Card(7));

    game.choose_pile(Pile::Discard).unwrap();
    assert!(matches!(game.step, Step::Holding { card: 10, .. }));
    assert_eq!(game.draw.len(), 3);
}

#[test]
fn the_host_can_end_the_game_early_without_scoring_the_current_round() {
    let mut game = playing(3, 1);
    game.totals = vec![30, 12, 12];
    take(&mut game, Pile::Draw, 7);

    game.end_early().unwrap();
    assert!(game.finished());
    assert_eq!(
        game.phase(),
        PhaseView::Finished {
            round: 1,
            winners: vec![1, 2],
            ended_early: true
        }
    );
    assert_eq!(game.totals, [30, 12, 12], "the unfinished round is not scored");
    assert_eq!(game.end_early(), Err(Rejection::WrongPhase));
    assert_eq!(game.next_round(), Err(Rejection::WrongPhase));
    assert_eq!(game.exchange(1, 0, 0), Err(Rejection::WrongPhase));
    assert_eq!(game.choose_pile(Pile::Draw), Err(Rejection::WrongPhase));
}
