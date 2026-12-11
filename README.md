# Floorjoe

Floorjoe is an original digital grid card game for 2–8 players. The Rust server owns the decks, grids, turn order, and scores. Each player uses their own device and the center device has one shared session for the draw and discard piles.

## Play on your devices

```sh
docker build -t floorjoe-server .
docker run --rm -p 8080:8080 floorjoe-server
```

On the server computer, open `http://localhost:8080`. On other devices connected to the same network, open the server's LAN address, for example `http://192.168.1.20:8080`. Use the LAN address on the host's device as well so its invite and pairing links work on the other devices.

1. On a player device, create a room. Invite the other players with the room code or player link.
2. On the center device, open the private pairing link from the host's lobby. Keep the center screen where all players can reach it.
3. When everyone has joined, the host starts the game. Choose a pile on the center screen, then place the selected card on the active player's screen.
4. After the scores appear, the host can start a rematch with the same players and center device.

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

Start the server as shown above, then paste this block into a second Bash or Zsh terminal with `curl` and `jq` installed. It creates a room, adds a second player, and uses the pile session to draw for the host. The host then places that card in the top-left cell.

```bash
(
  set -e
  api=http://localhost:8080/api/rooms
  post() { curl -fsS -H 'Content-Type: application/json' "$@"; }
  view() { curl -fsS -H "Authorization: Bearer $1" "$room"; }
  move() {
    body=$(jq -nc --argjson revision "$2" --argjson action "$3" '{revision: $revision, action: $action}')
    post -H "Authorization: Bearer $1" -d "$body" "$room/commands"
  }

  created=$(post -d '{"name":"Jo"}' "$api")
  room="$api/$(jq -r '.room_code' <<< "$created")"
  host=$(jq -r '.player.token' <<< "$created")
  pile=$(jq -r '.pile.token' <<< "$created")
  post -d '{"name":"Sam"}' "$room/join" >/dev/null

  revision=$(view "$host" | jq -r '.revision')
  started=$(move "$host" "$revision" '{"type":"start"}')
  move "$pile" "$(jq -r '.revision' <<< "$started")" '{"type":"choose_pile","source":"draw"}' >/dev/null
  pending=$(view "$host")
  echo "Drawn card: $(jq -r '.pending_card' <<< "$pending")"
  move "$host" "$(jq -r '.revision' <<< "$pending")" '{"type":"place_card","row":0,"column":0}' |
    jq '{players, phase, grid}'
)
```

The grid shows the placed card in the top-left cell, and `phase.active_player_id` is `1`, Sam's seat.

## Run the backend tests

```sh
cargo test --locked
```

The tests start their own servers on temporary ports. They exercise complete two-player and eight-player matches through HTTP, check WebSocket privacy, reconnects and rematches, and verify deck accounting, pile recycling, and scoring ties. The Docker build stage can run the same suite.

```sh
docker build --target build -t floorjoe-build .
docker run --rm floorjoe-build cargo test --locked
```

## Prototype rules

The prototype uses 120 cards with 12 copies of each rank from 1 to 10. The server deals everyone a face-down grid of three rows and four columns and turns over one card to begin the discard pile. The host starts the match and takes the first turn. Seats follow join order.

1. On the center device, choose the draw pile or the top discard for the current player.
2. On their own device, that player sees the selected card and must place it face up in a still-hidden position. The replaced card goes onto the discard pile.
3. If the draw pile is empty, the server shuffles the cards underneath the top discard to refill it before play continues.
4. After six turns per player, reveal the remaining cards. Add the values in each grid and deduct 10 points for each row whose four cards are strictly increasing from left to right. The lowest total wins and ties share the win.

## Device protocol

All room endpoints are under `/api/rooms`. JSON requests use `Content-Type: application/json`. Room codes let players join the lobby. The host pairs the center display by transferring the room code and its separate pile token to that device. The display token authorizes whoever uses the shared device to select a pile for the current turn.

| Request | Authentication | Result |
| --- | --- | --- |
| `POST /api/rooms` with `{"name":"Jo"}` | None | `201` with `room_code`, the host `player` session, and the shared `pile` session. |
| `POST /api/rooms/{code}/join` with `{"name":"Sam"}` | Room code | `201` with a player session. Join while the room is in the lobby. |
| `GET /api/rooms/{code}` | `Authorization: Bearer <token>` | `200` with the latest snapshot for this session. |
| `POST /api/rooms/{code}/commands` | `Authorization: Bearer <token>` | `200` with the resulting snapshot for this session. |
| WebSocket `/api/rooms/{code}/events` | First text message `{"token":"<token>"}` within five seconds | An initial JSON snapshot, followed by updated snapshots. |

A player session has `token`, `role: "player"`, `player_id`, and `is_host`. The pile session has `token` and `role: "pile"`. Save the room code and token on each device to resume that seat after a reload or lost connection. Keep the pile token on the center device after pairing.

Commands require the `revision` from the last snapshot. This makes actions conditional on the state the device saw. Here is a placement request at revision 3.

```json
{"revision":3,"action":{"type":"place_card","row":0,"column":2}}
```

| Action object | Device | Allowed phase |
| --- | --- | --- |
| `{"type":"start"}` | Host player | `lobby`, with at least two players |
| `{"type":"choose_pile","source":"draw"}` or `{"type":"choose_pile","source":"discard"}` | Pile | `choose_pile` |
| `{"type":"place_card","row":0,"column":2}` | Active player | `place_card`, on a hidden position |
| `{"type":"rematch"}` | Host player | `finished`. Deals a new match with the same room and device sessions. |

Rows and columns are zero-based. Rejected actions leave the room unchanged. Game errors have `error` and `message` fields. On `409 stale_revision`, use the latest snapshot before offering the action again. If WebSocket and HTTP responses arrive out of order, keep the snapshot with the highest revision. The event stream can coalesce rapid changes because every message is a full snapshot.

This example shows the active player's snapshot after the center device selects a pile.

```json
{
  "room_code": "AB2DEF",
  "revision": 3,
  "you": {"role":"player","player_id":0,"is_host":true},
  "players": [{"id":0,"name":"Jo"},{"id":1,"name":"Sam"}],
  "phase": {"type":"place_card","active_player_id":0,"lap":1},
  "grid": [[null,null,null,null],[null,null,null,null],[null,null,null,null]],
  "pending_card": 4,
  "piles": null
}
```

`you` describes the session role without its token. `phase.type` is `lobby`, `choose_pile`, `place_card`, or `finished`. The two turn phases include the active player ID and lap number. `finished` carries `scores` with `player_id`, `card_total`, `ascending_rows`, and `total`, plus the `winners` array of player IDs.

A player sees their grid, where `null` cells are hidden. The drawn card is private to the active player until placement. The pile display sees `piles: {"draw_count":94,"discard_top":7}` instead of a grid. In the lobby, both views have `grid: null` and `piles: null`.
