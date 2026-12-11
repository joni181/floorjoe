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
    let guest = guest["token"].as_str().unwrap();
    let mut guest_socket = server.connect(&lobby, guest).await;
    let mut pile_socket = server.connect(&lobby, &lobby.pile).await;
    next_snapshot(&mut guest_socket, 1).await;
    next_snapshot(&mut pile_socket, 1).await;
    server
        .command(&lobby, &lobby.host, 1, json!({"type":"start"}))
        .await
        .expect(Status::OK);
    let host = next_snapshot(&mut host_socket, 2).await;
    let pile = next_snapshot(&mut pile_socket, 2).await;
    next_snapshot(&mut guest_socket, 2).await;
    assert_eq!(host["grid"], hidden_grid());
    assert_eq!(host["piles"], Value::Null);
    assert!(host["you"].get("token").is_none());
    assert_eq!(pile["grid"], Value::Null);

    let draw = json!({"type":"choose_pile", "source":"discard"});
    server
        .command(&lobby, &lobby.host, 2, draw.clone())
        .await
        .error(Status::FORBIDDEN, "wrong_role");
    let (a, b) = tokio::join!(
        server.command(&lobby, &lobby.pile, 2, draw.clone()),
        server.command(&lobby, &lobby.pile, 2, draw),
    );
    let (accepted, rejected) = if a.status == Status::OK {
        (a, b)
    } else {
        (b, a)
    };
    let accepted = accepted.expect(Status::OK);
    rejected.error(Status::CONFLICT, "stale_revision");
    assert_eq!(accepted, next_snapshot(&mut pile_socket, 3).await);
    assert_eq!(accepted["piles"]["discard_top"], Value::Null);
    assert_eq!(accepted["pending_card"], Value::Null);
    let pending = next_snapshot(&mut host_socket, 3).await;
    assert_eq!(pending["pending_card"], pile["piles"]["discard_top"]);
    assert!(pending["pending_card"].is_number());
    let guest_view = next_snapshot(&mut guest_socket, 3).await;
    assert_eq!(guest_view["pending_card"], Value::Null);
    assert_eq!(guest_view["grid"], hidden_grid());

    host_socket.close(None).await.unwrap();
    let mut resumed = server.connect(&lobby, &lobby.host).await;
    assert_eq!(next_snapshot(&mut resumed, 3).await, pending);
    server
        .command(&lobby, &lobby.host, 3, json!({"type":"rematch"}))
        .await
        .error(Status::CONFLICT, "wrong_phase");
    let place = json!({"type":"place_card", "row":0, "column":0});
    server
        .command(&lobby, guest, 3, place.clone())
        .await
        .error(Status::FORBIDDEN, "not_your_turn");
    server
        .command(
            &lobby,
            &lobby.host,
            3,
            json!({"type":"place_card", "row":3, "column":0}),
        )
        .await
        .error(Status::BAD_REQUEST, "invalid_position");
    assert_eq!(server.snapshot(&lobby, &lobby.host).await, pending);
    let placed = server
        .command(&lobby, &lobby.host, 3, place)
        .await
        .expect(Status::OK);
    assert_eq!(placed, next_snapshot(&mut resumed, 4).await);
    assert_eq!(placed["grid"][0][0], pending["pending_card"]);
    assert_eq!(placed["pending_card"], Value::Null);
    assert_eq!(
        placed["phase"],
        json!({"type":"choose_pile", "active_player_id":1, "lap":1})
    );
    assert_eq!(
        next_snapshot(&mut guest_socket, 4).await["grid"],
        hidden_grid()
    );
}

fn hidden_grid() -> Value {
    json!([
        [null, null, null, null],
        [null, null, null, null],
        [null, null, null, null]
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
    let mut pile_socket = server.connect(&lobby, &lobby.pile).await;
    let guest_finished = next_snapshot(&mut guest_socket, revision).await;
    assert_eq!(next_snapshot(&mut pile_socket, revision).await, finished);

    for token in [&guest, &lobby.pile] {
        server
            .command(&lobby, token, revision, json!({"type":"rematch"}))
            .await
            .error(Status::FORBIDDEN, "wrong_role");
    }
    assert_eq!(server.snapshot(&lobby, &lobby.pile).await, finished);

    let rematch = server
        .command(&lobby, &lobby.host, revision, json!({"type":"rematch"}))
        .await
        .expect(Status::OK);
    assert_eq!(rematch["revision"], revision + 1);
    assert_eq!(rematch["room_code"], finished["room_code"]);
    assert_eq!(rematch["players"], finished["players"]);
    assert_eq!(
        rematch["you"],
        json!({"role":"player", "player_id":0, "is_host":true})
    );
    assert_eq!(
        rematch["phase"],
        json!({"type":"choose_pile", "active_player_id":0, "lap":1})
    );
    assert_eq!(rematch["grid"], hidden_grid());
    assert_eq!(rematch["pending_card"], Value::Null);

    let guest_rematch = next_snapshot(&mut guest_socket, revision + 1).await;
    assert_eq!(guest_rematch["you"], guest_finished["you"]);
    assert_eq!(guest_rematch["phase"], rematch["phase"]);
    assert_eq!(guest_rematch["grid"], hidden_grid());
    let pile_rematch = next_snapshot(&mut pile_socket, revision + 1).await;
    assert_eq!(pile_rematch["phase"], rematch["phase"]);
    assert_eq!(pile_rematch["piles"]["draw_count"], 95);
    assert!(pile_rematch["piles"]["discard_top"].is_number());
    assert_eq!(pile_rematch["grid"], Value::Null);

    server
        .command(&lobby, &lobby.host, revision, json!({"type":"rematch"}))
        .await
        .error(Status::CONFLICT, "stale_revision");
    let drawn = server
        .command(
            &lobby,
            &lobby.pile,
            revision + 1,
            json!({"type":"choose_pile", "source":"draw"}),
        )
        .await
        .expect(Status::OK);
    assert_eq!(drawn["piles"]["draw_count"], 94);
    let placed = server
        .command(
            &lobby,
            &lobby.host,
            revision + 2,
            json!({"type":"place_card", "row":0, "column":0}),
        )
        .await
        .expect(Status::OK);
    assert_eq!(
        placed["phase"],
        json!({"type":"choose_pile", "active_player_id":1, "lap":1})
    );
}

struct FinishedMatch {
    server: Server,
    lobby: Lobby,
    players: Vec<String>,
    snapshot: Value,
}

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
    server
        .command(
            &lobby,
            &lobby.host,
            (player_count - 1) as u64,
            json!({"type":"start"}),
        )
        .await
        .expect(Status::OK);

    let mut refill_seen = false;
    for lap in 1..=6 {
        let position = lap - 1;
        for (seat, token) in players.iter().enumerate() {
            let pile = server.snapshot(&lobby, &lobby.pile).await;
            assert_eq!(
                pile["phase"],
                json!({"type":"choose_pile", "active_player_id":seat, "lap":lap})
            );
            let source = if lap == 1 && seat == 0 {
                "discard"
            } else {
                "draw"
            };
            let selected = server
                .command(
                    &lobby,
                    &lobby.pile,
                    pile["revision"].as_u64().unwrap(),
                    json!({"type":"choose_pile", "source":source}),
                )
                .await
                .expect(Status::OK);
            let revision = selected["revision"].as_u64().unwrap();
            if lap == 2 && seat == 0 {
                server
                    .command(
                        &lobby,
                        token,
                        revision,
                        json!({"type":"place_card", "row":0, "column":0}),
                    )
                    .await
                    .error(Status::CONFLICT, "occupied_position");
            }
            let placed = server
                .command(
                    &lobby,
                    token,
                    revision,
                    json!({"type":"place_card", "row":position / 4, "column":position % 4}),
                )
                .await
                .expect(Status::OK);
            if source == "draw" && pile["piles"]["draw_count"] == 1 {
                let refilled = server.snapshot(&lobby, &lobby.pile).await;
                assert!(refilled["piles"]["draw_count"].as_u64().unwrap() > 0);
                refill_seen = true;
            }
            let grid = placed["grid"].as_array().unwrap();
            let visible = grid
                .iter()
                .flat_map(|row| row.as_array().unwrap())
                .filter(|cell| cell.is_number())
                .count();
            let last_turn = lap == 6 && seat == player_count - 1;
            assert_eq!(visible, if last_turn { 12 } else { lap });
        }
    }

    assert_eq!(refill_seen, player_count == 8);
    let finished = server.snapshot(&lobby, &lobby.pile).await;
    assert_eq!(finished["phase"]["type"], "finished");
    for (seat, token) in players.iter().enumerate() {
        let view = server.snapshot(&lobby, token).await;
        assert_eq!(view["phase"], finished["phase"]);
        let cards: Vec<_> = view["grid"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|row| row.as_array().unwrap())
            .map(|card| card.as_u64().unwrap())
            .collect();
        assert_eq!(cards.len(), 12);
        assert!(cards.iter().all(|rank| (1..=10).contains(rank)));
        assert_eq!(
            view["phase"]["scores"][seat]["card_total"],
            cards.iter().sum::<u64>()
        );
    }
    server
        .command(
            &lobby,
            &lobby.pile,
            finished["revision"].as_u64().unwrap(),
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
