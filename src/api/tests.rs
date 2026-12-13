use std::net::SocketAddr;
use std::time::Duration;

use axum::body::Bytes;
use axum::http::{Method, Request, StatusCode as Status, header};
use futures_util::{SinkExt, StreamExt};
use http_body_util::{BodyExt, Full};
use hyper_util::client::legacy::{Client, connect::HttpConnector};
use hyper_util::rt::TokioExecutor;
use serde_json::{Value, json};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use tokio::time::timeout;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};

const WAIT: Duration = Duration::from_secs(5);
const ROOMS: &str = "/api/rooms";
type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

struct Server {
    addr: SocketAddr,
    client: Client<HttpConnector, Full<Bytes>>,
    task: JoinHandle<()>,
}

impl Server {
    async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let task = tokio::spawn(async move {
            axum::serve(listener, super::router()).await.unwrap();
        });
        let client = Client::builder(TokioExecutor::new()).build_http();
        Self { addr, client, task }
    }

    async fn request(&self, path: &str, token: Option<&str>, body: Option<Value>) -> Reply {
        let method = if body.is_some() {
            Method::POST
        } else {
            Method::GET
        };
        self.send(method, path, token, body).await
    }

    async fn send(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> Reply {
        let mut request = Request::builder()
            .method(method)
            .uri(format!("http://{}{path}", self.addr));
        if let Some(token) = token {
            request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        let body = if let Some(json) = body {
            request = request.header(header::CONTENT_TYPE, "application/json");
            Full::from(json.to_string())
        } else {
            Full::default()
        };
        let request = request.body(body).unwrap();

        timeout(WAIT, async {
            let response = self.client.request(request).await.unwrap();
            let status = response.status();
            let bytes = response.into_body().collect().await.unwrap().to_bytes();
            let body = if bytes.is_empty() {
                Value::Null
            } else {
                serde_json::from_slice(&bytes).unwrap()
            };
            Reply { status, body }
        })
        .await
        .expect("HTTP request timed out")
    }

    async fn create(&self) -> Lobby {
        let data = self
            .request(ROOMS, None, Some(json!({"name": "Host"})))
            .await
            .expect(Status::CREATED);
        assert_eq!(data["player"]["role"], "player");
        assert_eq!(data["player"]["is_host"], true);
        assert_eq!(data["pile"]["role"], "pile");
        Lobby {
            path: format!("{ROOMS}/{}", data["room_code"].as_str().unwrap()),
            host: data["player"]["token"].as_str().unwrap().into(),
            pile: data["pile"]["token"].as_str().unwrap().into(),
        }
    }

    async fn join(&self, lobby: &Lobby, name: &str) -> Reply {
        // Room codes printed on the table can also be entered in lowercase.
        self.request(
            &format!("{}/join", lobby.path.to_ascii_lowercase()),
            None,
            Some(json!({"name":name})),
        )
        .await
    }

    async fn snapshot(&self, lobby: &Lobby, token: &str) -> Value {
        self.request(&lobby.path, Some(token), None)
            .await
            .expect(Status::OK)
    }

    async fn command(&self, lobby: &Lobby, token: &str, revision: u64, action: Value) -> Reply {
        self.request(
            &format!("{}/commands", lobby.path),
            Some(token),
            Some(json!({"revision":revision, "action":action})),
        )
        .await
    }

    async fn leave(&self, lobby: &Lobby, token: &str) -> Reply {
        let path = format!("{}/leave", lobby.path);
        self.send(Method::POST, &path, Some(token), None).await
    }

    async fn close(&self, lobby: &Lobby, token: &str) -> Reply {
        self.send(Method::DELETE, &lobby.path, Some(token), None)
            .await
    }

    async fn connect(&self, lobby: &Lobby, token: &str) -> Socket {
        let url = format!("ws://{}{}/events", self.addr, lobby.path);
        let (mut socket, _) = timeout(WAIT, connect_async(url))
            .await
            .expect("WebSocket upgrade timed out")
            .unwrap();
        socket
            .send(Message::Text(json!({"token":token}).to_string().into()))
            .await
            .unwrap();
        socket
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.task.abort();
    }
}

struct Lobby {
    path: String,
    host: String,
    pile: String,
}

struct Reply {
    status: Status,
    body: Value,
}

impl Reply {
    fn expect(self, status: Status) -> Value {
        assert_eq!(self.status, status, "response body: {}", self.body);
        self.body
    }

    fn error(self, status: Status, code: &str) {
        assert_eq!(self.expect(status)["error"], code);
    }
}

async fn next_message(socket: &mut Socket) -> Message {
    timeout(WAIT, socket.next())
        .await
        .expect("WebSocket message timed out")
        .expect("WebSocket closed")
        .unwrap()
}

async fn next_snapshot(socket: &mut Socket, revision: u64) -> Value {
    let Message::Text(text) = next_message(socket).await else {
        panic!("expected a WebSocket snapshot");
    };
    let snapshot: Value = serde_json::from_str(text.as_str()).unwrap();
    assert_eq!(snapshot["revision"], revision);
    snapshot
}

#[tokio::test]
async fn lobby_enforces_capacity_and_restricts_start_to_the_host() {
    let server = Server::start().await;
    server
        .request("/healthz", None, None)
        .await
        .expect(Status::NO_CONTENT);
    server
        .request(ROOMS, None, Some(json!({"name":"  "})))
        .await
        .error(Status::BAD_REQUEST, "invalid_name");
    let lobby = server.create().await;
    let before_join = server.snapshot(&lobby, &lobby.host).await;
    assert_eq!(before_join["phase"], json!({"type":"lobby"}));
    server
        .command(&lobby, &lobby.host, 0, json!({"type":"start"}))
        .await
        .error(Status::CONFLICT, "need_players");
    server
        .command(&lobby, &lobby.host, 0, json!({"type":"rematch"}))
        .await
        .error(Status::CONFLICT, "wrong_phase");
    assert_eq!(server.snapshot(&lobby, &lobby.host).await, before_join);

    let guest = server
        .join(&lobby, "  Guest  ")
        .await
        .expect(Status::CREATED);
    assert_eq!(guest["player_id"], 1);
    assert_eq!(guest["is_host"], false);
    server
        .command(
            &lobby,
            guest["token"].as_str().unwrap(),
            1,
            json!({"type":"start"}),
        )
        .await
        .error(Status::FORBIDDEN, "wrong_role");
    server
        .command(&lobby, &lobby.host, 0, json!({"type":"start"}))
        .await
        .error(Status::CONFLICT, "stale_revision");

    for seat in 2..8 {
        let player = server
            .join(&lobby, &format!("Seat {seat}"))
            .await
            .expect(Status::CREATED);
        assert_eq!(player["player_id"], seat);
    }
    server
        .join(&lobby, "Overflow")
        .await
        .error(Status::CONFLICT, "room_full");
    let host = server
        .command(&lobby, &lobby.host, 7, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    assert_eq!(host["players"].as_array().unwrap().len(), 8);
    assert_eq!(host["players"][1]["name"], "Guest");
    server
        .join(&lobby, "Late")
        .await
        .error(Status::CONFLICT, "lobby_closed");
}

#[tokio::test]
async fn room_credentials_cannot_read_or_subscribe_to_another_room() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let other = server.create().await;
    server
        .request(&lobby.path, None, None)
        .await
        .error(Status::UNAUTHORIZED, "unauthorized");
    server
        .request(&lobby.path, Some(&other.host), None)
        .await
        .error(Status::UNAUTHORIZED, "unauthorized");
    server
        .command(
            &lobby,
            &other.pile,
            0,
            json!({"type":"choose_pile", "source":"draw"}),
        )
        .await
        .error(Status::UNAUTHORIZED, "unauthorized");
    let mut socket = server.connect(&lobby, &other.host).await;
    let Message::Close(Some(frame)) = next_message(&mut socket).await else {
        panic!("an unauthorized socket received data");
    };
    assert_eq!(u16::from(frame.code), 1008);
}


/// Read snapshots until one reaches `revision`, since the event stream may coalesce updates.
async fn wait_for(socket: &mut Socket, revision: u64) -> Value {
    loop {
        let Message::Text(text) = next_message(socket).await else {
            panic!("expected a WebSocket snapshot");
        };
        let snapshot: Value = serde_json::from_str(text.as_str()).unwrap();
        let current = snapshot["revision"].as_u64().unwrap();
        assert!(current <= revision, "skipped past revision {revision}");
        if current == revision {
            return snapshot;
        }
    }
}

fn revision(snapshot: &Value) -> u64 {
    snapshot["revision"].as_u64().unwrap()
}

fn cells(layout: &Value) -> Vec<&Value> {
    layout
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|row| row.as_array().unwrap())
        .collect()
}

fn count_cells(layout: &Value, kind: &str) -> usize {
    cells(layout).iter().filter(|cell| **cell == kind).count()
}

fn visible_cards(layout: &Value) -> Vec<i64> {
    cells(layout).iter().filter_map(|cell| cell.as_i64()).collect()
}

/// The first position in reading order whose cell satisfies `wanted`.
fn first_cell(layout: &Value, wanted: impl Fn(&Value) -> bool) -> Option<(usize, usize)> {
    (0..3)
        .flat_map(|row| (0..4).map(move |column| (row, column)))
        .find(|&(row, column)| wanted(&layout[row][column]))
}

fn place(action: &str, (row, column): (usize, usize)) -> Value {
    json!({"type": action, "row": row, "column": column})
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn one_pile_request_wins_and_only_the_active_player_can_see_and_place_its_card() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let mut host_socket = server.connect(&lobby, &lobby.host).await;
    next_snapshot(&mut host_socket, 0).await;
    let guest = server.join(&lobby, "Guest").await.expect(Status::CREATED);
    assert_eq!(
        next_snapshot(&mut host_socket, 1).await["players"][1]["name"],
        "Guest"
    );
    let guest = guest["token"].as_str().unwrap().to_string();
    let mut guest_socket = server.connect(&lobby, &guest).await;
    next_snapshot(&mut guest_socket, 1).await;
    let mut pile_socket = server.connect(&lobby, &lobby.pile).await;
    // Everyone learns that the center screen is connected.
    for socket in [&mut host_socket, &mut guest_socket, &mut pile_socket] {
        assert_eq!(next_snapshot(socket, 2).await["center_connected"], true);
    }
    server
        .command(&lobby, &lobby.host, 2, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    let host = next_snapshot(&mut host_socket, 3).await;
    let pile = next_snapshot(&mut pile_socket, 3).await;
    next_snapshot(&mut guest_socket, 3).await;
    assert_eq!(
        host["phase"],
        json!({"type":"setup", "round":1, "waiting_for":[0, 1]})
    );
    assert_eq!(host["players"][0]["layout"], hidden_grid());
    assert_eq!(host["players"][1]["total"], 0);
    assert_eq!(host["rounds"], json!([]));
    assert_eq!(host["last_move"], Value::Null);
    assert!(host["you"].get("token").is_none());
    assert_eq!(pile["piles"]["draw_count"], 150 - 24 - 1);
    assert!(pile["piles"]["discard_top"].is_number());

    // Setup: only players reveal, two cards each, before anyone may take a card.
    for token in [&lobby.pile, &lobby.host] {
        server
            .command(
                &lobby,
                token,
                3,
                json!({"type":"choose_pile", "source":"draw"}),
            )
            .await
            .error(Status::CONFLICT, "wrong_phase");
    }
    let mut current = 3;
    for token in [&lobby.host, &guest] {
        for position in [(0, 0), (0, 1)] {
            let reply = server
                .command(&lobby, token, current, place("reveal_card", position))
                .await
                .expect(Status::OK);
            current = revision(&reply);
        }
        server
            .command(&lobby, token, current, place("reveal_card", (0, 2)))
            .await
            .error(Status::CONFLICT, if token == &guest { "wrong_phase" } else { "reveal_limit" });
    }
    let host = wait_for(&mut host_socket, current).await;
    let guest_view = wait_for(&mut guest_socket, current).await;
    let pile = wait_for(&mut pile_socket, current).await;
    assert_eq!(host["players"], guest_view["players"], "layouts are public");
    assert_eq!(host["players"], pile["players"]);
    for player in host["players"].as_array().unwrap() {
        assert_eq!(count_cells(&player["layout"], "hidden"), 10);
    }

    // The highest revealed pair starts.
    let active = host["phase"]["active_player_id"].as_u64().unwrap() as usize;
    let sums: Vec<i64> = (0..2)
        .map(|seat| visible_cards(&host["players"][seat]["layout"]).iter().sum())
        .collect();
    assert_eq!(sums[active], *sums.iter().max().unwrap());
    assert_eq!(
        host["phase"],
        json!({"type":"choose_pile", "round":1, "active_player_id":active, "final_turns":null})
    );
    let tokens = [lobby.host.clone(), guest.clone()];
    let (active_token, idle_token) = (&tokens[active], &tokens[1 - active]);
    let (active_socket, idle_socket) = if active == 0 {
        (&mut host_socket, &mut guest_socket)
    } else {
        (&mut guest_socket, &mut host_socket)
    };

    let take = json!({"type":"choose_pile", "source":"discard"});
    server
        .command(&lobby, idle_token, current, take.clone())
        .await
        .error(Status::FORBIDDEN, "not_your_turn");
    let (a, b) = tokio::join!(
        server.command(&lobby, &lobby.pile, current, take.clone()),
        server.command(&lobby, &lobby.pile, current, take),
    );
    let (accepted, rejected) = if a.status == Status::OK {
        (a, b)
    } else {
        (b, a)
    };
    let accepted = accepted.expect(Status::OK);
    rejected.error(Status::CONFLICT, "stale_revision");
    current += 1;
    assert_eq!(accepted, next_snapshot(&mut pile_socket, current).await);
    let taken = pile["piles"]["discard_top"].clone();
    assert_eq!(accepted["piles"]["discard_top"], Value::Null);
    assert_eq!(accepted["pending_card"], Value::Null);
    assert_eq!(
        accepted["phase"],
        json!({
            "type":"place_card", "round":1, "active_player_id":active, "final_turns":null,
            "source":"discard", "card":taken,
        })
    );
    let pending = next_snapshot(active_socket, current).await;
    assert_eq!(pending["pending_card"], taken);
    let idle_view = next_snapshot(idle_socket, current).await;
    assert_eq!(idle_view["pending_card"], Value::Null);

    // A reconnecting device resumes the same view.
    active_socket.close(None).await.unwrap();
    let mut resumed = server.connect(&lobby, active_token).await;
    assert_eq!(next_snapshot(&mut resumed, current).await, pending);

    for action in ["rematch", "next_round"] {
        server
            .command(&lobby, &lobby.host, current, json!({"type": action}))
            .await
            .error(Status::CONFLICT, "wrong_phase");
    }
    server
        .command(&lobby, idle_token, current, place("place_card", (0, 0)))
        .await
        .error(Status::FORBIDDEN, "not_your_turn");
    server
        .command(&lobby, active_token, current, place("reject_card", (2, 3)))
        .await
        .error(Status::CONFLICT, "must_exchange");
    server
        .command(&lobby, active_token, current, place("place_card", (3, 0)))
        .await
        .error(Status::BAD_REQUEST, "invalid_position");
    assert_eq!(server.snapshot(&lobby, active_token).await, pending);

    let placed = server
        .command(&lobby, active_token, current, place("place_card", (2, 3)))
        .await
        .expect(Status::OK);
    current += 1;
    assert_eq!(placed, next_snapshot(&mut resumed, current).await);
    assert_eq!(placed["players"][active]["layout"][2][3], taken);
    assert_eq!(placed["last_move"]["id"], 1);
    assert_eq!(placed["last_move"]["kind"], "exchange");
    assert_eq!(placed["last_move"]["source"], "discard");
    assert_eq!(placed["last_move"]["shown"], taken);
    assert_eq!(placed["last_move"]["discarded_was_hidden"], true);
    assert_eq!(placed["last_move"]["discarded"], placed["piles"]["discard_top"]);
    assert_eq!(placed["pending_card"], Value::Null);
    assert_eq!(placed["piles"]["discard_top"].is_number(), true);
    assert_eq!(
        placed["phase"],
        json!({"type":"choose_pile", "round":1, "active_player_id":1 - active, "final_turns":null})
    );
    assert_eq!(
        next_snapshot(idle_socket, current).await["players"],
        placed["players"]
    );
}

fn hidden_grid() -> Value {
    json!([
        ["hidden", "hidden", "hidden", "hidden"],
        ["hidden", "hidden", "hidden", "hidden"],
        ["hidden", "hidden", "hidden", "hidden"]
    ])
}

#[tokio::test]
async fn completes_a_two_player_match() {
    play_match(2).await;
}

#[tokio::test]
async fn completes_an_eight_player_match_with_a_draw_pile_refill() {
    play_match(8).await;
}

#[tokio::test]
async fn only_the_host_can_end_a_game_early() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let guest = server.join(&lobby, "Guest").await.expect(Status::CREATED);
    let guest = guest["token"].as_str().unwrap();
    let end = json!({"type":"end_game"});
    server
        .command(&lobby, &lobby.host, 1, end.clone())
        .await
        .error(Status::CONFLICT, "wrong_phase");
    server
        .command(&lobby, &lobby.host, 1, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    for token in [guest, lobby.pile.as_str()] {
        server
            .command(&lobby, token, 2, end.clone())
            .await
            .error(Status::FORBIDDEN, "wrong_role");
    }

    let ended = server
        .command(&lobby, &lobby.host, 2, end.clone())
        .await
        .expect(Status::OK);
    assert_eq!(
        ended["phase"],
        json!({"type":"finished", "round":1, "winners":[0, 1], "ended_early":true})
    );
    assert_eq!(ended["rounds"], json!([]), "the unfinished round is not scored");
    server
        .command(&lobby, &lobby.host, 3, end)
        .await
        .error(Status::CONFLICT, "wrong_phase");
    server
        .command(&lobby, guest, 3, place("reveal_card", (0, 0)))
        .await
        .error(Status::CONFLICT, "wrong_phase");
    let rematch = server
        .command(&lobby, &lobby.host, 3, json!({"type":"rematch"}))
        .await
        .expect(Status::OK);
    assert_eq!(rematch["phase"]["type"], "setup");
}

#[tokio::test]
async fn the_host_can_reopen_the_lobby_after_the_game_so_new_players_can_join() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let guest = server.join(&lobby, "Guest").await.expect(Status::CREATED);
    let guest = guest["token"].as_str().unwrap();
    let back = json!({"type":"back_to_lobby"});
    server
        .command(&lobby, &lobby.host, 1, back.clone())
        .await
        .error(Status::CONFLICT, "wrong_phase");
    server
        .command(&lobby, &lobby.host, 1, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    server
        .command(&lobby, &lobby.host, 2, back.clone())
        .await
        .error(Status::CONFLICT, "wrong_phase");
    server
        .join(&lobby, "Late")
        .await
        .error(Status::CONFLICT, "lobby_closed");
    server
        .command(&lobby, &lobby.host, 2, json!({"type":"end_game"}))
        .await
        .expect(Status::OK);
    for token in [guest, lobby.pile.as_str()] {
        server
            .command(&lobby, token, 3, back.clone())
            .await
            .error(Status::FORBIDDEN, "wrong_role");
    }

    let reopened = server
        .command(&lobby, &lobby.host, 3, back.clone())
        .await
        .expect(Status::OK);
    assert_eq!(reopened["phase"], json!({"type":"lobby"}));
    assert_eq!(reopened["rounds"], json!([]));
    assert_eq!(reopened["last_move"], Value::Null);
    server
        .command(&lobby, &lobby.host, 4, back)
        .await
        .error(Status::CONFLICT, "wrong_phase");

    server.join(&lobby, "Late").await.expect(Status::CREATED);
    let started = server
        .command(&lobby, &lobby.host, 5, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    assert_eq!(
        started["phase"],
        json!({"type":"setup", "round":1, "waiting_for":[0, 1, 2]})
    );
    for player in started["players"].as_array().unwrap() {
        assert_eq!(player["total"], 0);
    }
}

#[tokio::test]
async fn players_can_leave_the_lobby_and_their_seats_are_renumbered() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let mut tokens = Vec::new();
    for name in ["Ana", "Ben"] {
        let session = server.join(&lobby, name).await.expect(Status::CREATED);
        tokens.push(session["token"].as_str().unwrap().to_owned());
    }
    let (ana, ben) = (&tokens[0], &tokens[1]);
    let mut ben_socket = server.connect(&lobby, ben).await;
    let mut ana_socket = server.connect(&lobby, ana).await;
    next_snapshot(&mut ben_socket, 2).await;
    next_snapshot(&mut ana_socket, 2).await;

    for token in [lobby.host.as_str(), lobby.pile.as_str()] {
        server
            .leave(&lobby, token)
            .await
            .error(Status::FORBIDDEN, "wrong_role");
    }
    server.leave(&lobby, ana).await.expect(Status::NO_CONTENT);
    server
        .leave(&lobby, ana)
        .await
        .error(Status::UNAUTHORIZED, "unauthorized");
    let Message::Close(Some(frame)) = next_message(&mut ana_socket).await else {
        panic!("the leaving player's socket should close");
    };
    assert_eq!(u16::from(frame.code), 4000);

    let ben_view = next_snapshot(&mut ben_socket, 3).await;
    assert_eq!(
        ben_view["you"],
        json!({"role":"player", "player_id":1, "is_host":false})
    );
    let names: Vec<_> = ben_view["players"]
        .as_array()
        .unwrap()
        .iter()
        .map(|player| (player["id"].clone(), player["name"].clone()))
        .collect();
    assert_eq!(names, [(json!(0), json!("Host")), (json!(1), json!("Ben"))]);

    server
        .command(&lobby, &lobby.host, 3, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    server
        .leave(&lobby, ben)
        .await
        .error(Status::CONFLICT, "wrong_phase");
}

#[tokio::test]
async fn the_host_orders_the_seats_and_stays_the_host() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let mut tokens = Vec::new();
    for name in ["Ana", "Ben"] {
        let session = server.join(&lobby, name).await.expect(Status::CREATED);
        tokens.push(session["token"].as_str().unwrap().to_owned());
    }
    let ana = &tokens[0];
    let order = |order: Value| json!({"type":"set_order", "order":order});

    server
        .command(&lobby, ana, 2, order(json!([1, 0, 2])))
        .await
        .error(Status::FORBIDDEN, "wrong_role");
    for invalid in [json!([]), json!([0, 1]), json!([0, 1, 1]), json!([1, 2, 3])] {
        server
            .command(&lobby, &lobby.host, 2, order(invalid))
            .await
            .error(Status::BAD_REQUEST, "invalid_order");
    }

    let reply = server
        .command(&lobby, &lobby.host, 2, order(json!([1, 2, 0])))
        .await
        .expect(Status::OK);
    let names: Vec<_> = reply["players"]
        .as_array()
        .unwrap()
        .iter()
        .map(|player| player["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["Ana", "Ben", "Host"]);
    assert_eq!(
        reply["you"],
        json!({"role":"player", "player_id":2, "is_host":true})
    );
    assert_eq!(
        server.snapshot(&lobby, ana).await["you"],
        json!({"role":"player", "player_id":0, "is_host":false})
    );

    // The host keeps control when a player in front of them leaves.
    server.leave(&lobby, ana).await.expect(Status::NO_CONTENT);
    let started = server
        .command(&lobby, &lobby.host, 4, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    assert_eq!(
        started["you"],
        json!({"role":"player", "player_id":1, "is_host":true})
    );
    server
        .command(&lobby, &lobby.host, 5, order(json!([1, 0])))
        .await
        .error(Status::CONFLICT, "wrong_phase");
}

#[tokio::test]
async fn the_active_player_can_choose_a_pile_without_a_center_screen() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let guest = server.join(&lobby, "Guest").await.expect(Status::CREATED);
    let tokens = [lobby.host.as_str(), guest["token"].as_str().unwrap()];
    let mut current = server
        .command(&lobby, &lobby.host, 1, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    assert_eq!(current["center_connected"], false);
    for token in tokens {
        for position in [(0, 0), (0, 1)] {
            current = server
                .command(&lobby, token, revision(&current), place("reveal_card", position))
                .await
                .expect(Status::OK);
        }
    }
    let active = current["phase"]["active_player_id"].as_u64().unwrap() as usize;
    let draw = json!({"type":"choose_pile", "source":"draw"});
    server
        .command(&lobby, tokens[1 - active], revision(&current), draw.clone())
        .await
        .error(Status::FORBIDDEN, "not_your_turn");
    current = server
        .command(&lobby, tokens[active], revision(&current), draw.clone())
        .await
        .expect(Status::OK);
    assert_eq!(current["phase"]["type"], "place_card");
    assert_eq!(current["pending_card"], current["phase"]["card"]);
    for token in tokens {
        server
            .command(&lobby, token, revision(&current), draw.clone())
            .await
            .error(Status::CONFLICT, "wrong_phase");
    }
}

#[tokio::test]
async fn players_learn_when_the_last_center_screen_is_gone() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let mut host_socket = server.connect(&lobby, &lobby.host).await;
    assert_eq!(next_snapshot(&mut host_socket, 0).await["center_connected"], false);

    let mut first = server.connect(&lobby, &lobby.pile).await;
    assert_eq!(next_snapshot(&mut first, 1).await["center_connected"], true);
    assert_eq!(next_snapshot(&mut host_socket, 1).await["center_connected"], true);

    // Reloading the center screen replaces its connection without any visible change.
    let mut second = server.connect(&lobby, &lobby.pile).await;
    next_snapshot(&mut second, 1).await;
    first.close(None).await.unwrap();
    tokio::time::sleep(super::CENTER_GRACE * 4).await;
    assert_eq!(server.snapshot(&lobby, &lobby.host).await["revision"], 1);

    second.close(None).await.unwrap();
    assert_eq!(next_snapshot(&mut host_socket, 2).await["center_connected"], false);
}

#[tokio::test]
async fn players_can_leave_after_the_game_and_are_dropped_from_the_next_game() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let mut tokens = Vec::new();
    for name in ["Ana", "Ben"] {
        let session = server.join(&lobby, name).await.expect(Status::CREATED);
        tokens.push(session["token"].as_str().unwrap().to_owned());
    }
    let (ana, ben) = (&tokens[0], &tokens[1]);
    server
        .command(&lobby, &lobby.host, 2, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    server
        .leave(&lobby, ana)
        .await
        .error(Status::CONFLICT, "wrong_phase");
    server
        .command(&lobby, &lobby.host, 3, json!({"type":"end_game"}))
        .await
        .expect(Status::OK);

    for token in [lobby.host.as_str(), lobby.pile.as_str()] {
        server
            .leave(&lobby, token)
            .await
            .error(Status::FORBIDDEN, "wrong_role");
    }
    server.leave(&lobby, ana).await.expect(Status::NO_CONTENT);
    server
        .request(&lobby.path, Some(ana), None)
        .await
        .error(Status::UNAUTHORIZED, "unauthorized");
    let finished = server.snapshot(&lobby, ben).await;
    assert_eq!(finished["phase"]["type"], "finished");
    let left: Vec<_> = finished["players"]
        .as_array()
        .unwrap()
        .iter()
        .map(|player| (player["name"].clone(), player["left"].clone()))
        .collect();
    assert_eq!(
        left,
        [
            (json!("Host"), json!(false)),
            (json!("Ana"), json!(true)),
            (json!("Ben"), json!(false)),
        ],
        "the results keep every seat"
    );

    let rematch = server
        .command(&lobby, &lobby.host, 5, json!({"type":"rematch"}))
        .await
        .expect(Status::OK);
    assert_eq!(
        rematch["phase"],
        json!({"type":"setup", "round":1, "waiting_for":[0, 1]})
    );
    let ben_view = server.snapshot(&lobby, ben).await;
    assert_eq!(
        ben_view["you"],
        json!({"role":"player", "player_id":1, "is_host":false})
    );
    assert_eq!(ben_view["players"][1]["name"], "Ben");

    server
        .command(&lobby, &lobby.host, 6, json!({"type":"end_game"}))
        .await
        .expect(Status::OK);
    server.leave(&lobby, ben).await.expect(Status::NO_CONTENT);
    server
        .command(&lobby, &lobby.host, 8, json!({"type":"rematch"}))
        .await
        .error(Status::CONFLICT, "need_players");
    let reopened = server
        .command(&lobby, &lobby.host, 8, json!({"type":"back_to_lobby"}))
        .await
        .expect(Status::OK);
    assert_eq!(reopened["phase"], json!({"type":"lobby"}));
    assert_eq!(reopened["players"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn the_host_can_close_the_room_and_every_session_ends() {
    let server = Server::start().await;
    let lobby = server.create().await;
    let guest = server.join(&lobby, "Guest").await.expect(Status::CREATED);
    let guest = guest["token"].as_str().unwrap();
    let mut guest_socket = server.connect(&lobby, guest).await;
    next_snapshot(&mut guest_socket, 1).await;
    let mut pile_socket = server.connect(&lobby, &lobby.pile).await;
    next_snapshot(&mut guest_socket, 2).await;
    next_snapshot(&mut pile_socket, 2).await;

    for token in [guest, lobby.pile.as_str()] {
        server
            .close(&lobby, token)
            .await
            .error(Status::FORBIDDEN, "wrong_role");
    }
    server
        .close(&lobby, &lobby.host)
        .await
        .expect(Status::NO_CONTENT);
    for socket in [&mut guest_socket, &mut pile_socket] {
        let Message::Close(Some(frame)) = next_message(socket).await else {
            panic!("every socket in a closed room should close");
        };
        assert_eq!(u16::from(frame.code), 4000);
    }
    for token in [lobby.host.as_str(), guest, lobby.pile.as_str()] {
        server
            .request(&lobby.path, Some(token), None)
            .await
            .error(Status::NOT_FOUND, "room_not_found");
    }
    server
        .join(&lobby, "Late")
        .await
        .error(Status::NOT_FOUND, "room_not_found");
}

#[tokio::test]
async fn only_the_host_can_rematch_and_connected_devices_keep_their_sessions() {
    let FinishedMatch {
        server,
        lobby,
        mut players,
        snapshot: finished,
    } = play_match(2).await;
    let guest = players.pop().unwrap();
    let revision = finished["revision"].as_u64().unwrap();
    let mut guest_socket = server.connect(&lobby, &guest).await;
    next_snapshot(&mut guest_socket, revision).await;
    let mut pile_socket = server.connect(&lobby, &lobby.pile).await;
    // The center screen connecting is the only change to the finished game.
    let revision = revision + 1;
    let guest_finished = next_snapshot(&mut guest_socket, revision).await;
    let finished = {
        let mut expected = finished;
        expected["revision"] = json!(revision);
        expected["center_connected"] = json!(true);
        expected
    };
    assert_eq!(next_snapshot(&mut pile_socket, revision).await, finished);

    for token in [&guest, &lobby.pile] {
        server
            .command(&lobby, token, revision, json!({"type":"rematch"}))
            .await
            .error(Status::FORBIDDEN, "wrong_role");
    }
    server
        .command(&lobby, &lobby.host, revision, json!({"type":"next_round"}))
        .await
        .error(Status::CONFLICT, "wrong_phase");
    assert_eq!(server.snapshot(&lobby, &lobby.pile).await, finished);

    let rematch = server
        .command(&lobby, &lobby.host, revision, json!({"type":"rematch"}))
        .await
        .expect(Status::OK);
    assert_eq!(rematch["revision"], revision + 1);
    assert_eq!(rematch["room_code"], finished["room_code"]);
    assert_eq!(
        rematch["you"],
        json!({"role":"player", "player_id":0, "is_host":true})
    );
    assert_eq!(
        rematch["phase"],
        json!({"type":"setup", "round":1, "waiting_for":[0, 1]})
    );
    assert_eq!(rematch["rounds"], json!([]));
    for (player, before) in rematch["players"]
        .as_array()
        .unwrap()
        .iter()
        .zip(finished["players"].as_array().unwrap())
    {
        assert_eq!(player["name"], before["name"]);
        assert_eq!(player["total"], 0, "a rematch resets the score pad");
        assert_eq!(player["layout"], hidden_grid());
    }
    assert_eq!(rematch["pending_card"], Value::Null);

    let guest_rematch = next_snapshot(&mut guest_socket, revision + 1).await;
    assert_eq!(guest_rematch["you"], guest_finished["you"]);
    assert_eq!(guest_rematch["phase"], rematch["phase"]);
    let pile_rematch = next_snapshot(&mut pile_socket, revision + 1).await;
    assert_eq!(pile_rematch["players"], rematch["players"]);
    assert_eq!(pile_rematch["piles"]["draw_count"], 125);
    assert!(pile_rematch["piles"]["discard_top"].is_number());

    server
        .command(&lobby, &lobby.host, revision, json!({"type":"rematch"}))
        .await
        .error(Status::CONFLICT, "stale_revision");
    server
        .command(
            &lobby,
            &guest,
            revision + 1,
            place("reveal_card", (1, 1)),
        )
        .await
        .expect(Status::OK);
}

struct FinishedMatch {
    server: Server,
    lobby: Lobby,
    players: Vec<String>,
    snapshot: Value,
}

/// Plays complete rounds until the game ends, checking each rule through the API.
///
/// Every turn reveals or replaces exactly one hidden card: cards from the discard pile are
/// exchanged into the first hidden position, and cards from the draw pile are rejected in favour
/// of revealing it. Every fourth turn takes the discard pile.
async fn play_match(player_count: usize) -> FinishedMatch {
    let server = Server::start().await;
    let lobby = server.create().await;
    let mut players = vec![lobby.host.clone()];
    for seat in 1..player_count {
        let session = server
            .join(&lobby, &format!("Seat {seat}"))
            .await
            .expect(Status::CREATED);
        players.push(session["token"].as_str().unwrap().into());
    }
    let mut snapshot = server
        .command(
            &lobby,
            &lobby.host,
            (player_count - 1) as u64,
            json!({"type":"start"}),
        )
        .await
        .expect(Status::OK);

    let mut refill_seen = false;
    let mut totals = vec![0; player_count];
    let mut previous_finisher = None;
    let mut turn = 0;
    for round in 1.. {
        assert!(round <= 40, "the game did not reach 100 points");
        assert_eq!(snapshot["phase"]["type"], "setup");
        assert_eq!(snapshot["phase"]["round"], round);
        assert_eq!(
            snapshot["piles"]["draw_count"],
            150 - 12 * player_count - 1
        );
        for (seat, token) in players.iter().enumerate() {
            for position in [(0, 0), (1, 1)] {
                snapshot = server
                    .command(&lobby, token, revision(&snapshot), place("reveal_card", position))
                    .await
                    .expect(Status::OK);
            }
            assert_eq!(count_cells(&snapshot["players"][seat]["layout"], "hidden"), 10);
        }

        let starter = snapshot["phase"]["active_player_id"].as_u64().unwrap() as usize;
        match previous_finisher {
            None => {
                let sums: Vec<i64> = (0..player_count)
                    .map(|seat| visible_cards(&snapshot["players"][seat]["layout"]).iter().sum())
                    .collect();
                assert_eq!(sums[starter], *sums.iter().max().unwrap());
            }
            Some(finisher) => assert_eq!(starter, finisher),
        }

        let mut finisher = None;
        let mut expected_active = starter;
        let mut draw_count = snapshot["piles"]["draw_count"].as_u64().unwrap();
        while snapshot["phase"]["type"] == "choose_pile" {
            let phase = &snapshot["phase"];
            let active = phase["active_player_id"].as_u64().unwrap() as usize;
            assert_eq!(active, expected_active, "play proceeds clockwise");
            assert_ne!(Some(active), finisher, "the finisher takes no extra turn");
            let token = &players[active];
            let source = if turn % 4 == 3 { "discard" } else { "draw" };
            let discard_top = snapshot["piles"]["discard_top"].clone();
            assert!(discard_top.is_number());

            let selected = server
                .command(
                    &lobby,
                    &lobby.pile,
                    revision(&snapshot),
                    json!({"type":"choose_pile", "source":source}),
                )
                .await
                .expect(Status::OK);
            let held = server.snapshot(&lobby, token).await;
            let card = held["pending_card"].clone();
            assert!(card.is_number());
            // The held card is public, whichever pile it came from.
            assert_eq!(selected["phase"]["card"], card);
            if source == "discard" {
                assert_eq!(card, discard_top);
            } else {
                assert_eq!(selected["piles"]["draw_count"], draw_count - 1);
            }
            let bystander = &players[(active + 1) % player_count];
            assert_eq!(
                server.snapshot(&lobby, bystander).await["pending_card"],
                Value::Null
            );

            let layout = &held["players"][active]["layout"];
            let hidden = count_cells(layout, "hidden");
            let target = first_cell(layout, |cell| *cell == "hidden").unwrap();
            let action = if source == "discard" { "place_card" } else { "reject_card" };
            snapshot = server
                .command(&lobby, token, revision(&held), place(action, target))
                .await
                .expect(Status::OK);
            turn += 1;

            let after = &snapshot["players"][active]["layout"];
            if snapshot["phase"]["type"] == "choose_pile" {
                let cell = &after[target.0][target.1];
                let removed = *cell == "removed";
                if action == "place_card" {
                    assert!(removed || *cell == card);
                } else {
                    assert!(removed || cell.is_number());
                    if !removed {
                        assert_eq!(snapshot["piles"]["discard_top"], card);
                    }
                }
                assert_eq!(count_cells(after, "hidden"), hidden - 1);
                let new_draw_count = snapshot["piles"]["draw_count"].as_u64().unwrap();
                if new_draw_count > draw_count {
                    refill_seen = true;
                }
                draw_count = new_draw_count;
            }

            let final_turns = &snapshot["phase"]["final_turns"];
            match finisher {
                None if hidden == 1 => {
                    finisher = Some(active);
                    if snapshot["phase"]["type"] == "choose_pile" {
                        assert_eq!(
                            *final_turns,
                            json!({"finisher_id":active, "remaining":player_count - 1})
                        );
                    }
                }
                None => assert_eq!(*final_turns, Value::Null),
                Some(finisher) => {
                    if snapshot["phase"]["type"] == "choose_pile" {
                        assert_eq!(final_turns["finisher_id"], finisher);
                    }
                }
            }
            expected_active = (active + 1) % player_count;
        }

        // Every other player had exactly one final turn before scoring.
        let finisher = finisher.expect("someone revealed every card");
        assert_eq!(expected_active, finisher);
        let result = snapshot["rounds"].as_array().unwrap().last().unwrap().clone();
        assert_eq!(snapshot["rounds"].as_array().unwrap().len(), round);
        assert_eq!(result["round"], round);
        assert_eq!(result["finisher_id"], finisher);

        let mut raws = Vec::new();
        for seat in 0..player_count {
            let layout = &snapshot["players"][seat]["layout"];
            assert_eq!(count_cells(layout, "hidden"), 0, "all cards are revealed");
            for column in 0..4 {
                let column: Vec<_> = (0..3).map(|row| layout[row][column].clone()).collect();
                let all_removed = column.iter().all(|cell| *cell == "removed");
                let any_removed = column.iter().any(|cell| *cell == "removed");
                assert_eq!(all_removed, any_removed, "columns are removed whole");
                assert!(
                    any_removed || !(column[0] == column[1] && column[1] == column[2]),
                    "a matching column remains: {column:?}"
                );
            }
            raws.push(visible_cards(layout).iter().sum::<i64>());
        }
        let doubled = raws[finisher] > 0
            && (0..player_count).any(|seat| seat != finisher && raws[seat] <= raws[finisher]);
        for seat in 0..player_count {
            let score = &result["scores"][seat];
            let penalised = doubled && seat == finisher;
            let recorded = if penalised { 2 * raws[seat] } else { raws[seat] };
            totals[seat] += recorded;
            assert_eq!(
                *score,
                json!({
                    "player_id":seat, "card_total":raws[seat], "doubled":penalised,
                    "score":recorded, "total":totals[seat],
                })
            );
            assert_eq!(snapshot["players"][seat]["total"], totals[seat]);
        }

        if totals.iter().any(|&total| total >= 100) {
            let lowest = *totals.iter().min().unwrap();
            let winners: Vec<_> = (0..player_count)
                .filter(|&seat| totals[seat] == lowest)
                .collect();
            assert_eq!(
                snapshot["phase"],
                json!({"type":"finished", "round":round, "winners":winners, "ended_early":false})
            );
            break;
        }
        assert_eq!(
            snapshot["phase"],
            json!({"type":"round_over", "round":round, "next_player_id":finisher})
        );
        let next = json!({"type":"next_round"});
        {
            server
                .command(&lobby, &players[1], revision(&snapshot), next.clone())
                .await
                .error(Status::FORBIDDEN, "wrong_role");
        }
        snapshot = server
            .command(&lobby, &lobby.host, revision(&snapshot), next)
            .await
            .expect(Status::OK);
        previous_finisher = Some(finisher);
    }

    assert_eq!(refill_seen, player_count == 8);
    let finished = server.snapshot(&lobby, &lobby.pile).await;
    assert_eq!(finished["phase"], snapshot["phase"]);
    for token in &players {
        let view = server.snapshot(&lobby, token).await;
        assert_eq!(view["phase"], finished["phase"]);
        assert_eq!(view["players"], finished["players"]);
        assert_eq!(view["rounds"], finished["rounds"]);
    }
    server
        .command(
            &lobby,
            &lobby.pile,
            revision(&finished),
            json!({"type":"choose_pile", "source":"draw"}),
        )
        .await
        .error(Status::CONFLICT, "wrong_phase");
    assert_eq!(server.snapshot(&lobby, &lobby.pile).await, finished);
    FinishedMatch {
        server,
        lobby,
        players,
        snapshot: finished,
    }
}
