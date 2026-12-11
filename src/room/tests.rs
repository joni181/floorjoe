use super::{Game, PhaseView, Pile, Turn};

#[test]
fn deal_accounts_for_every_card_at_all_table_sizes() {
    for players in 2..=8 {
        let game = Game::deal(players);
        assert_eq!(game.grids.len(), players);
        assert_eq!(game.draw.len(), 119 - 12 * players);
        assert_eq!(game.discard.len(), 1);

        let mut counts = [0; 11];
        for cell in game.grids.iter().flatten().flatten() {
            assert!(!cell.revealed);
            counts[usize::from(cell.card)] += 1;
        }
        for &card in game.draw.iter().chain(&game.discard) {
            counts[usize::from(card)] += 1;
        }
        assert_eq!(counts, [0, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12]);
    }
}

#[test]
fn refilling_draw_pile_preserves_the_latest_discard() {
    let mut game = Game::deal(2);
    game.draw = vec![7];
    game.discard = vec![3, 4, 9];
    game.grids[0][0][0].card = 10;

    game.choose_pile(Pile::Draw).unwrap();
    assert!(matches!(game.turn, Turn::PlaceCard(7)));
    assert!(game.draw.is_empty());
    game.place_card(0, 0, 0).unwrap();

    let mut recycled = game.draw.clone();
    recycled.sort_unstable();
    assert_eq!(recycled, [3, 4, 9]);
    assert_eq!(game.discard, [10]);
    assert_eq!(game.grid_view(0)[0][0], Some(7));

    game.choose_pile(Pile::Discard).unwrap();
    assert!(matches!(game.turn, Turn::PlaceCard(10)));
    assert!(game.discard.is_empty());
    assert_eq!(game.draw.len(), 3);
}

#[test]
fn final_scoring_includes_hidden_cards_and_awards_shared_wins() {
    let mut game = Game::deal(3);
    let boards = [
        [[1, 2, 3, 4], [5, 5, 6, 7], [9, 8, 7, 6]],
        [[4, 3, 2, 1], [1, 2, 6, 7], [9, 8, 10, 10]],
        [[5; 4]; 3],
    ];
    for (player, (grid, ranks)) in game.grids.iter_mut().zip(boards).enumerate() {
        for (index, (cell, rank)) in grid
            .iter_mut()
            .flatten()
            .zip(ranks.into_iter().flatten())
            .enumerate()
        {
            cell.card = rank;
            cell.revealed = index < if player < 2 { 6 } else { 5 };
        }
    }
    game.completed_turns = 17;
    game.turn = Turn::PlaceCard(5);
    assert_eq!(game.grid_view(0)[2], [None; 4]);

    game.place_card(2, 1, 1).unwrap();
    let PhaseView::Finished { scores, winners } = game.phase() else {
        panic!("the final placement did not finish the game");
    };
    let totals: Vec<_> = scores
        .iter()
        .map(|score| {
            (
                score.player_id,
                score.card_total,
                score.ascending_rows,
                score.total,
            )
        })
        .collect();
    assert_eq!(totals, [(0, 63, 1, 53), (1, 63, 1, 53), (2, 60, 0, 60)]);
    assert_eq!(winners, [0, 1]);
    for (player, grid) in boards.iter().enumerate() {
        assert_eq!(game.grid_view(player), grid.map(|row| row.map(Some)));
    }
}
