# Floorjoe — detailed rules

The Floorjoe rules described in detail.

## 1. Game overview and objective

- **Players:** 2–8.
- **Components:** 150 numbered playing cards, a score pad, and instructions. Have a pen or pencil available.
- **Objective:** finish with the **lowest cumulative score** across several rounds.

Each player has a personal card layout. Low values reduce its cost; negative values reduce its sum. Scores are recorded after each round. The game ends after a completed round leaves at least one player with **100 or more cumulative points**. Reaching 100 triggers the end; it is not the winning condition. The lowest total wins.

## 2. Complete deck composition

There are **15 distinct values**, ranging from **−2 through 12**, and **150 cards in total**. The distribution is not uniform:

| Card value | Number of copies |
| ---: | ---: |
| −2 | 5 |
| −1 | 10 |
| 0 | 15 |
| 1 | 10 |
| 2 | 10 |
| 3 | 10 |
| 4 | 10 |
| 5 | 10 |
| 6 | 10 |
| 7 | 10 |
| 8 | 10 |
| 9 | 10 |
| 10 | 10 |
| 11 | 10 |
| 12 | 10 |
| **Total** | **150** |

Count check: `5 + 10 + 15 + (12 × 10) = 150`.

The deck consists of number cards; no action cards or wild cards are required.

## 3. Set up each round

1. Gather and shuffle the full deck, including cards discarded in the previous round.
2. Deal **12 cards face down to every player**, without inspecting them.
3. Each player arranges their cards into **four vertical columns of three cards**: three rows and four columns overall.
4. Turn one undealt card face up in the centre to begin the shared **discard pile**.
5. Stack the other undealt cards face down beside it as the shared **draw pile**.
6. Every player reveals **exactly two** cards of their choice in their own layout. The other ten remain hidden. The two chosen positions need not be in different rows or columns.

The initial layout, with `?` representing a hidden card, has this shape:

```text
             Column
           1  2  3  4
Top        ?  ?  ?  ?
Middle     ?  ?  ?  ?
Bottom     ?  ?  ?  ?
```

Setup is repeated every round; cumulative scores carry over.

Derived draw-pile size after setup: `150 − (12 × players) − 1`.

| Players | Cards in player layouts | Cards in draw pile |
| ---: | ---: | ---: |
| 2 | 24 | 125 |
| 3 | 36 | 113 |
| 4 | 48 | 101 |
| 5 | 60 | 89 |
| 6 | 72 | 77 |
| 7 | 84 | 65 |
| 8 | 96 | 53 |

## 4. Starting player and turn order

- **First round:** the player with the highest sum of their two revealed cards starts.
- **Later rounds:** the player who triggered the end of the previous round starts, even if they received a scoring penalty.
- Play proceeds **clockwise**.

For example, revealed cards `11` and `−1` total `10`, which starts ahead of `5` and `4`, totalling `9`. First-round starting ties are addressed in section 10.

## 5. A normal turn

Take exactly one top card from either shared pile, then complete the corresponding action:

| Source | Available action | Required result |
| --- | --- | --- |
| Face-up discard pile | Exchange only | Replace one card in your layout with the taken card, face up. |
| Face-down draw pile | Exchange | Inspect the drawn card; replace one layout card with it, face up. |
| Face-down draw pile | Reject | Discard the drawn card face up; reveal one hidden layout card. |

For either exchange, choose any existing position in your own layout, whether its card is face up or face down. Put the replaced card face up onto the discard pile. A hidden replacement target must be selected **without peeking**; discovering its value does not let you undo the exchange.

A discard-pile card must be used. You cannot take it merely to discard it again. Rejecting a draw-pile card requires revealing a hidden card; discarding alone is incomplete. An exchange does not also grant an extra reveal. Resolve matching columns, check for the end trigger, and pass clockwise.

### Information and legal choices

You may inspect the card drawn from the face-down pile before deciding whether to keep it. Your other face-down cards remain unknown until a rule reveals or removes them. Replacing an already visible card is legal and can leave your hidden-card count unchanged. There is no general requirement to reveal a new hidden card on every turn, and no standard “last card” announcement.

Example: draw a `9` while your layout has a visible `12`. You may replace the `12`, reducing that position by three points, or reject the `9` and reveal a hidden card instead. You cannot reject the `9`, inspect a hidden card, and then choose to exchange after seeing it.

## 6. Matching columns: mandatory removal

When **all three cards in one vertical column are face up and have the same value**, discard the whole column. This is mandatory, including for zero or negative values. A hidden card cannot complete a visible match merely because its unknown value happens to be equal.

- A match can result from an exchange or a reveal.
- Horizontal rows, diagonals, pairs, and equal values scattered across columns do not qualify.
- Remove all three cards; their contribution to the round score becomes zero.
- Leave the remaining columns intact. Removed positions are not refilled, and cards are not rearranged to manufacture new columns.
- The rule also applies when hidden cards are revealed for final scoring.

**Discard order matters:** if an exchange completes the column, discard the replaced card first, then place the matching triplet on top. The next player can take the resulting top discard normally.

Examples:

- Two visible `8`s and a hidden card: exchanging a drawn `8` for the hidden card removes that column. The removed hidden card is discarded first, then the three `8`s; an `8` is now the top discard.
- Three visible `−1`s must also be removed. Their contribution changes from `−3` to `0`, increasing the layout's total by three. Removal is not always beneficial.

## 7. Triggering and completing the end of a round

The first player with **no face-down cards remaining in their layout** triggers the round's final phase. Removed columns do not need to be refilled or revealed. Call this player the **finisher**.

1. Complete the finisher's turn, including column removal.
2. Each **other player gets exactly one final turn**, continuing clockwise.
3. The finisher gets no additional turn.
4. Another player revealing their last hidden card during this phase does not restart the final-turn sequence or change the finisher.
5. After those turns, reveal all remaining hidden cards in every layout.
6. Remove any matching vertical columns created by that final reveal, then score.

The final reveal is a scoring step, not another opportunity to draw or exchange.

Example with clockwise order A → B → C → D: if C finishes, D, A, and B each play once, then everyone scores. C does not play again. Players can therefore finish the round having taken different numbers of turns.

## 8. Round scoring and the finisher's penalty

After the final reveals and column removals, sum the printed values of every card remaining in each player's layout. Include cards that were hidden until scoring. Negative values subtract; zeros add nothing; discarded cards contribute nothing. An empty layout sums to zero.

Only the **finisher** can receive the doubling penalty. Their positive round sum is doubled if **any other player has an equal or lower round sum**. Thus, avoiding the penalty requires being strictly lowest. Zero and negative sums are never doubled. Compare this round's sums, not cumulative scores.

```text
raw[i] = sum of player i's remaining cards after column removal

if i is the finisher
   and raw[i] > 0
   and any other player j has raw[j] <= raw[i]:
    round_score[i] = 2 * raw[i]
else:
    round_score[i] = raw[i]

cumulative[i] = previous_cumulative[i] + round_score[i]
```

Worked examples, with A as finisher:

| A's raw sum | B's raw sum | C's raw sum | A records | Reason |
| ---: | ---: | ---: | ---: | --- |
| 7 | 9 | 14 | 7 | Strictly lowest. |
| 7 | 5 | 14 | 14 | Another player is lower. |
| 7 | 7 | 14 | 14 | A tie is enough for the penalty. |
| 0 | −3 | 8 | 0 | Zero is exempt. |
| −2 | −4 | 8 | −2 | Negative sums are exempt. |

The penalty affects only that round's points, not previously accumulated points. For example, a previous total of `43` plus a penalized round sum of `7` becomes `43 + 14 = 57`. A previous total of `43` plus an unpenalized `−2` becomes `41`.

## 9. Next round and game end

Record everyone's adjusted round score and update every cumulative total. If any total is **at least 100**, stop and compare all final totals; the lowest wins. Otherwise, shuffle the complete deck and prepare another round. The previous finisher starts it.

For example, final totals of A `103`, B `61`, and C `58` end the game with C winning. The 100-point check uses recorded totals after scoring and penalties, not a running estimate of cards currently visible on the table.

## 10. Unspecified cases and supplemental conventions

The official English booklet is brief. Keep these cases distinct from its explicit rules:

| Case | What the booklet specifies | Practical convention, if needed |
| --- | --- | --- |
| Tie for the highest starting sum | Highest sum starts; no tie procedure is given. | Choose randomly among tied players before play. |
| Tie for lowest final cumulative score | Lowest total wins; no final tiebreaker is given. | Share the win, or agree on a tiebreaker before starting. |
| Draw pile exhausted | No replenishment procedure appears in the cited booklet. | Keep the top discard face up; shuffle all discards beneath it into a new face-down draw pile. |

For replenishment, finish the current turn and any column removal first so the correct top discard remains available. Removed columns are in the discard pile and can consequently re-enter the draw pile. This procedure continues the same round without redealing or resetting layouts.
