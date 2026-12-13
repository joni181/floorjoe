# Floorjoe

Floorjoe is a digital grid card game for 2–8 players. The Rust server owns the decks, grids, turn order, and scores. Each player uses their own device. A center device in the middle of the table can show the draw and discard piles; without one, players use the piles on their own devices.

## Play on your devices

```sh
docker build -t floorjoe-server .
docker run --rm -p 8080:8080 floorjoe-server
```

On the server computer, open `http://localhost:8080`. On other devices connected to the same network, open the server's LAN address, for example `http://192.168.1.20:8080`. Use the LAN address on the host's device as well so its invite and pairing links work on the other devices.

1. On a player device, create a room. Invite the other players with the room code or player link. Players can leave the lobby before the game starts or once it has ended, and the host can close it for everyone. Turns follow the list of players, so the host can use the arrows to put it in the order everyone sits.
2. If you want a center screen, open the private pairing link from the host's lobby on that device. Keep the center screen where all players can reach it. If the game started without one, the host can show the pairing link again from the menu in the header.
3. When everyone has joined, the host starts the game. Each player turns over two cards on their own screen.
4. On each turn, choose a pile on the center screen or on the active player's device. That player then taps a card in their layout to swap it, or taps the discard pile to discard a drawn card and turns over a face-down card.

   While a center screen is connected, each player can turn on **Show the piles here** in the menu. Without one, the piles are always on the players' devices.
5. After each round's scores appear, the host deals the next round. The host can also end the game early from the menu in the header. When the game ends, the host can start a rematch with the same players and center device, or reopen the lobby so new players can join.

For Home Screen installation on iPhone or iPad, serve the app from an HTTPS address trusted by the devices. Forward both HTTP and WebSocket traffic to the same server when using an HTTPS reverse proxy. In Safari, use **Share → Add to Home Screen** and turn on **Open as Web App** when offered. The game needs a live connection to the server during play. [Apple's iPhone guide](https://support.apple.com/en-tj/guide/iphone/iphea86e5236/ios) · [Apple's iPad guide](https://support.apple.com/en-ke/guide/ipad/ipad8f1f7a29/ipados) · [Browser secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts)

The server stores rooms in memory. Devices can reconnect during a match with their existing tokens. A server restart clears all rooms. Run one instance so every device in a room reaches the same game state.

## Develop locally

Use Rust 1.94 or later and Node 24. To build the web client and serve it alongside the API locally, run these commands from the project directory.

```sh
npm --prefix web ci
npm --prefix web run build
cargo run --locked
```

The server binds to `0.0.0.0:8080` by default. Use `FLOORJOE_BIND` to override the address and `FLOORJOE_WEB_DIR` to serve a different frontend build. `GET /healthz` returns `204` when the server is running.

## Try a turn from the terminal

Start the server as shown above, then paste this block into a second Bash or Zsh terminal with `curl` and `jq` installed. It creates a room and adds a second player. Both players turn over the first two cards of their top row. The pile session then draws for the starting player, who swaps the card into the bottom-right position.

```bash
(
  set -e
  api=http://localhost:8080/api/rooms
  post() { curl -fsS -H 'Content-Type: application/json' "$@"; }
  view() { curl -fsS -H "Authorization: Bearer $1" "$room"; }
  move() {
    revision=$(view "$1" | jq -r '.revision')
    body=$(jq -nc --argjson revision "$revision" --argjson action "$2" '{revision: $revision, action: $action}')
    post -H "Authorization: Bearer $1" -d "$body" "$room/commands"
  }

  created=$(post -d '{"name":"Jo"}' "$api")
  room="$api/$(jq -r '.room_code' <<< "$created")"
  host=$(jq -r '.player.token' <<< "$created")
  pile=$(jq -r '.pile.token' <<< "$created")
  guest=$(post -d '{"name":"Sam"}' "$room/join" | jq -r '.token')
  tokens=("$host" "$guest")

  move "$host" '{"type":"start"}' >/dev/null
  for token in "${tokens[@]}"; do
    for column in 0 1; do
      move "$token" "{\"type\":\"reveal_card\",\"row\":0,\"column\":$column}" >/dev/null
    done
  done

  seat=$(view "$pile" | jq -r '.phase.active_player_id')
  player=${tokens[@]:$seat:1}
  move "$pile" '{"type":"choose_pile","source":"draw"}' >/dev/null
  echo "Seat $seat drew: $(view "$player" | jq -r '.pending_card')"
  move "$player" '{"type":"place_card","row":2,"column":3}' |
    jq -c --argjson seat "$seat" '.phase, .players[$seat].layout[]'
)
```

The starting seat's bottom-right card now shows the drawn card, and the next seat is choosing a pile.

## Run the backend tests

```sh
cargo test --locked
```

The unit tests in `src/room/tests.rs` cover each rule in [the game rules](docs/game%20rules.md): the deck, setup reveals, the starting player, exchanges and rejections, column removal, the final turns, the finisher's penalty, the end of the game, and pile recycling. The API tests start their own servers on temporary ports. They play complete multi-round two-player and eight-player games through HTTP and check every recorded score against the final layouts. They also check WebSocket privacy, reconnects and rematches. The Docker build stage can run the same suite.

```sh
docker build --target build -t floorjoe-build .
docker run --rm floorjoe-build cargo test --locked
```

## Rules

[docs/game rules.md](docs/game%20rules.md) has the complete rules. The server enforces them as written.

- The deck has 150 cards from −2 to 12. Everyone gets twelve face-down cards in four columns of three and turns over two of them. In the first round, the highest revealed pair starts; ties are drawn at random. Later rounds start with the previous round's finisher.
- On a turn, the active player or the center screen takes the top card of the draw pile or the discard pile. A discard must be swapped into the player's layout. A drawn card can be swapped in, or discarded so that the player turns over one of their face-down cards. Swaps can target face-up or face-down cards.
- A column of three equal face-up cards is discarded at once, on top of the card the turn replaced.
- The first player with no face-down cards finishes the round. Everyone else plays one more turn. All cards are then turned over, matching columns are removed, and the layouts are scored. A finisher with a positive sum is doubled unless their sum is strictly the lowest.
- When the draw pile runs out, the cards under the top discard are shuffled into a new draw pile.
- After any round that leaves a total at 100 or more, the lowest total wins. Tied players share the win.

## Device protocol

All room endpoints are under `/api/rooms`. JSON requests use `Content-Type: application/json`. Room codes let players join the lobby. The host pairs the center display by transferring the room code and its separate pile token to that device. The display token authorizes whoever uses the shared device to select a pile for the current turn.

| Request | Authentication | Result |
| --- | --- | --- |
| `POST /api/rooms` with `{"name":"Jo"}` | None | `201` with `room_code`, the host `player` session, and the shared `pile` session. |
| `POST /api/rooms/{code}/join` with `{"name":"Sam"}` | Room code | `201` with a player session. Join while the room is in the lobby. |
| `GET /api/rooms/{code}` | `Authorization: Bearer <token>` | `200` with the latest snapshot for this session. |
| `POST /api/rooms/{code}/commands` | `Authorization: Bearer <token>` | `200` with the resulting snapshot for this session. |
| `POST /api/rooms/{code}/leave` | `Authorization: Bearer <token>` of a player other than the host | `204`. Gives up the seat. In the lobby, later players move up one seat. After the game has finished, the seat stays on the score pad with `left: true` until the host deals a rematch or reopens the lobby. |
| `DELETE /api/rooms/{code}` | `Authorization: Bearer <token>` of the host | `204`. Closes the room. Every session ends and the room code stops working. |
| WebSocket `/api/rooms/{code}/events` | First text message `{"token":"<token>"}` within five seconds | An initial JSON snapshot, followed by updated snapshots. The socket closes with code `4000` when its session leaves or the host closes the room. |

A player session has `token`, `role: "player"`, `player_id`, and `is_host`. The pile session has `token` and `role: "pile"`. Save the room code and token on each device to resume that seat after a reload or lost connection. Keep the pile token on the center device after pairing.

Commands require the `revision` from the last snapshot. This makes actions conditional on the state the device saw. Here is a placement request at revision 7.

```json
{"revision":7,"action":{"type":"place_card","row":0,"column":2}}
```

| Action object | Device | Allowed phase |
| --- | --- | --- |
| `{"type":"set_order","order":[2,0,1]}` | Host player | `lobby`. Seats the players in this order, given as their current IDs. Every player gets a new `player_id`; the host stays the host in any seat. |
| `{"type":"start"}` | Host player | `lobby`, with at least two players |
| `{"type":"reveal_card","row":0,"column":2}` | Any player | `setup`, on one of their face-down cards, twice per round |
| `{"type":"choose_pile","source":"draw"}` or `{"type":"choose_pile","source":"discard"}` | Pile or active player | `choose_pile` |
| `{"type":"place_card","row":0,"column":2}` | Active player | `place_card`. Swaps the held card with any card still in the layout. |
| `{"type":"reject_card","row":0,"column":2}` | Active player | `place_card` with `source: "draw"`. Discards the drawn card and turns over that face-down card. |
| `{"type":"next_round"}` | Host player | `round_over`. Deals the next round. Totals carry over. |
| `{"type":"end_game"}` | Host player | Any phase after `start` except `finished`. Ends the game now. Completed rounds count; the current round is not scored. |
| `{"type":"rematch"}` | Host player | `finished`. Deals a new game with the same room and device sessions. |
| `{"type":"back_to_lobby"}` | Host player | `finished`. Returns to `lobby` and clears the score pad. New players can join again, and every device keeps its session. |

Rows and columns are zero-based. Rejected actions leave the room unchanged. Game errors have `error` and `message` fields. On `409 stale_revision`, use the latest snapshot before offering the action again. If WebSocket and HTTP responses arrive out of order, keep the snapshot with the highest revision. The event stream can coalesce rapid changes because every message is a full snapshot.

This example shows the active player's snapshot after the center device draws for them in round 2.

```json
{
  "room_code": "AB2DEF",
  "revision": 7,
  "you": {"role":"player","player_id":0,"is_host":true},
  "players": [
    {"id":0,"name":"Jo","total":24,"layout":[[11,-1,"hidden","hidden"],["hidden","hidden","hidden","hidden"],["hidden","hidden","hidden","hidden"]]},
    {"id":1,"name":"Sam","total":58,"layout":[[5,"hidden","removed","hidden"],["hidden",4,"removed","hidden"],["hidden","hidden","removed","hidden"]]}
  ],
  "phase": {"type":"place_card","round":2,"active_player_id":0,"final_turns":null,"source":"draw","card":4},
  "pending_card": 4,
  "piles": {"draw_count":112,"discard_top":7},
  "last_move": {"id":14,"player_id":1,"kind":"exchange","source":"discard","row":0,"column":0,"shown":5,"discarded":11,"discarded_was_hidden":false,"removed_columns":[]},
  "rounds": [{"round":1,"finisher_id":0,"scores":[
    {"player_id":0,"card_total":12,"doubled":true,"score":24,"total":24},
    {"player_id":1,"card_total":58,"doubled":false,"score":58,"total":58}
  ]}],
  "center_connected": true
}
```

`you` describes the session role without its token. Each layout is public, because nobody knows the values of the face-down cards, including their owner. A cell is a card value, `"hidden"` for a face-down card, or `"removed"` for a discarded column. `total` is the player's cumulative score, and `left` marks a player who left after the game finished. In the lobby, layouts and `piles` are `null`. `center_connected` is true while a center screen has an open event stream. It turns false eight seconds after the last one disconnects, so a reload goes unnoticed.

`phase.type` is one of these:

| Phase | Fields |
| --- | --- |
| `lobby` | None |
| `setup` | `round`, and `waiting_for` with the IDs of players who still need to turn over cards |
| `choose_pile` | `round`, `active_player_id`, and `final_turns` |
| `place_card` | The `choose_pile` fields plus `source` and `card`, the held card. Everyone sees it while the player picks a position. |
| `round_over` | `round` and `next_player_id`, the finisher who starts the next round |
| `finished` | `round`, `winners` (the IDs of the players with the lowest total), and `ended_early`, which is true when the host ended the game before a total reached 100 |

After a player finishes, `final_turns` is `{"finisher_id":0,"remaining":1}`. `remaining` counts the final turns left, including the current one. Before that, it is `null`. The active player's snapshot also repeats the held card in `pending_card`. `last_move` describes the latest completed turn, or is `null` before the first turn of a round. It has an increasing `id`, the `player_id`, `kind` (`exchange` or `reject`), `source`, the `row` and `column`, and `shown`, the card now face up there. It also has `discarded`, the card that went to the discard pile, and `discarded_was_hidden`, which is true when that card was face down until it was discarded. `removed_columns` lists the columns `{"column":2,"card":8}` that the move cleared. Devices use it to animate the turn. `rounds` lists every scored round. `card_total` is the layout's sum after column removal, `score` is the recorded score after any doubling, and `total` is the cumulative score.
