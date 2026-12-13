use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade, close_code};
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use rand::prelude::IndexedRandom;
use serde::{Deserialize, Serialize};
use tokio::sync::watch;
use tokio::time::{Instant, interval_at, sleep, timeout};
use uuid::Uuid;

use crate::room::{Command, Rejection, Room, Session, Snapshot};

#[cfg(test)]
mod tests;

type SharedRoom = Arc<Mutex<Room>>;
type Rooms = Arc<Mutex<HashMap<String, SharedRoom>>>;

pub fn router() -> Router {
    Router::new()
        .route("/healthz", get(|| async { StatusCode::NO_CONTENT }))
        .route("/api/rooms", post(create_room))
        .route("/api/rooms/{code}/join", post(join_room))
        .route("/api/rooms/{code}", get(get_room).delete(close_room))
        .route("/api/rooms/{code}/leave", post(leave_room))
        .route("/api/rooms/{code}/commands", post(command))
        .route("/api/rooms/{code}/events", get(events))
        .layer(DefaultBodyLimit::max(4096))
        .with_state(Rooms::default())
}

#[derive(Deserialize)]
struct Name {
    name: String,
}

#[derive(Serialize)]
struct CreatedRoom {
    room_code: String,
    player: Session,
    pile: Session,
}

async fn create_room(
    State(rooms): State<Rooms>,
    Json(body): Json<Name>,
) -> Result<(StatusCode, Json<CreatedRoom>), Rejection> {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rooms = rooms.lock().expect("room registry lock poisoned");
    let mut rng = rand::rng();
    let room_code = loop {
        let candidate: String = (0..6)
            .map(|_| char::from(*ALPHABET.choose(&mut rng).expect("alphabet is nonempty")))
            .collect();
        if !rooms.contains_key(&candidate) {
            break candidate;
        }
    };
    let (room, player, pile) = Room::new(room_code.clone(), body.name)?;
    rooms.insert(room_code.clone(), Arc::new(Mutex::new(room)));
    Ok((
        StatusCode::CREATED,
        Json(CreatedRoom {
            room_code,
            player,
            pile,
        }),
    ))
}

async fn join_room(
    State(rooms): State<Rooms>,
    Path(code): Path<String>,
    Json(body): Json<Name>,
) -> Result<(StatusCode, Json<Session>), Rejection> {
    let room = find_room(&rooms, &code)?;
    let session = room.lock().expect("room lock poisoned").join(body.name)?;
    Ok((StatusCode::CREATED, Json(session)))
}

async fn get_room(
    State(rooms): State<Rooms>,
    Path(code): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, Rejection> {
    let token = bearer_token(&headers)?;
    let room = find_room(&rooms, &code)?;
    let snapshot = room.lock().expect("room lock poisoned").snapshot(token)?;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(snapshot)))
}

async fn leave_room(
    State(rooms): State<Rooms>,
    Path(code): Path<String>,
    headers: HeaderMap,
) -> Result<StatusCode, Rejection> {
    let token = bearer_token(&headers)?;
    let room = find_room(&rooms, &code)?;
    room.lock().expect("room lock poisoned").leave(token)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn close_room(
    State(rooms): State<Rooms>,
    Path(code): Path<String>,
    headers: HeaderMap,
) -> Result<StatusCode, Rejection> {
    let token = bearer_token(&headers)?;
    let room = find_room(&rooms, &code)?;
    room.lock().expect("room lock poisoned").close(token)?;
    rooms
        .lock()
        .expect("room registry lock poisoned")
        .remove(&code.to_ascii_uppercase());
    Ok(StatusCode::NO_CONTENT)
}

async fn command(
    State(rooms): State<Rooms>,
    Path(code): Path<String>,
    headers: HeaderMap,
    Json(command): Json<Command>,
) -> Result<Json<Snapshot>, Rejection> {
    let token = bearer_token(&headers)?;
    let room = find_room(&rooms, &code)?;
    let snapshot = room
        .lock()
        .expect("room lock poisoned")
        .command(token, command)?;
    Ok(Json(snapshot))
}

async fn events(
    State(rooms): State<Rooms>,
    Path(code): Path<String>,
    upgrade: WebSocketUpgrade,
) -> Result<Response, Rejection> {
    let room = find_room(&rooms, &code)?;
    Ok(upgrade
        .max_message_size(1024)
        .max_frame_size(1024)
        .on_upgrade(move |socket| subscribe(socket, room)))
}

/// Close code for a socket whose session no longer exists.
const SESSION_ENDED: u16 = 4000;

/// How long a center screen may be gone before players get the piles on their own devices.
const CENTER_GRACE: Duration = Duration::from_millis(if cfg!(test) { 50 } else { 8_000 });

#[derive(Deserialize)]
struct Subscribe {
    token: Uuid,
}

async fn subscribe(mut socket: WebSocket, room: SharedRoom) {
    let Some(token) = subscription_token(&mut socket).await else {
        reject_subscription(&mut socket).await;
        return;
    };
    let subscription = {
        let mut room = room.lock().expect("room lock poisoned");
        match room.snapshot(token) {
            Ok(snapshot) => {
                let is_center = snapshot.is_for_center();
                if is_center {
                    room.center_connected();
                }
                room.subscribe(token)
                    .map(|(snapshot, changes)| (snapshot, changes, is_center))
            }
            Err(rejection) => Err(rejection),
        }
    };
    let Ok((snapshot, changes, is_center)) = subscription else {
        reject_subscription(&mut socket).await;
        return;
    };
    stream_snapshots(socket, &room, token, snapshot, changes).await;
    if is_center {
        sleep(CENTER_GRACE).await;
        room.lock()
            .expect("room lock poisoned")
            .center_disconnected();
    }
}

/// Sends a snapshot after every change until the socket closes or the session ends.
async fn stream_snapshots(
    mut socket: WebSocket,
    room: &SharedRoom,
    token: Uuid,
    snapshot: Snapshot,
    mut changes: watch::Receiver<u64>,
) {
    if send_snapshot(&mut socket, &snapshot).await.is_err() {
        return;
    }

    let interval = Duration::from_secs(25);
    let mut heartbeat = interval_at(Instant::now() + interval, interval);
    // A sleeping device never closes its socket, so a missing pong also ends the connection.
    let mut answered = true;
    loop {
        tokio::select! {
            result = changes.changed() => {
                if result.is_err() {
                    return;
                }
                let snapshot = {
                    let room = room.lock().expect("room lock poisoned");
                    // Coalesce updates while capturing the latest view under the same lock.
                    drop(changes.borrow_and_update());
                    room.snapshot(token)
                };
                let Ok(snapshot) = snapshot else {
                    // The session left the room or the host closed it.
                    let _ = send_message(&mut socket, Message::Close(Some(CloseFrame {
                        code: SESSION_ENDED,
                        reason: "session ended".into(),
                    }))).await;
                    return;
                };
                if send_snapshot(&mut socket, &snapshot).await.is_err() {
                    return;
                }
            }
            _ = heartbeat.tick() => {
                if !std::mem::replace(&mut answered, false) {
                    return;
                }
                if send_message(&mut socket, Message::Ping(Default::default())).await.is_err() {
                    return;
                }
            }
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => answered = true,
                Some(Ok(Message::Text(_) | Message::Binary(_))) => {
                    let _ = send_message(&mut socket, Message::Close(Some(CloseFrame {
                        code: close_code::POLICY,
                        reason: "use the HTTP command endpoint".into(),
                    }))).await;
                    return;
                }
                _ => return,
            }
        }
    }
}

async fn subscription_token(socket: &mut WebSocket) -> Option<Uuid> {
    let Some(Ok(Message::Text(text))) =
        timeout(Duration::from_secs(5), socket.recv()).await.ok()?
    else {
        return None;
    };
    serde_json::from_str::<Subscribe>(text.as_str())
        .ok()
        .map(|message| message.token)
}

async fn reject_subscription(socket: &mut WebSocket) {
    let _ = send_message(
        socket,
        Message::Close(Some(CloseFrame {
            code: close_code::POLICY,
            reason: "valid session token required".into(),
        })),
    )
    .await;
}

async fn send_snapshot(socket: &mut WebSocket, snapshot: &Snapshot) -> Result<(), ()> {
    let json = serde_json::to_string(snapshot).map_err(|_| ())?;
    send_message(socket, Message::Text(json.into())).await
}

async fn send_message(socket: &mut WebSocket, message: Message) -> Result<(), ()> {
    timeout(Duration::from_secs(5), socket.send(message))
        .await
        .map_err(|_| ())?
        .map_err(|_| ())
}

fn find_room(rooms: &Rooms, code: &str) -> Result<SharedRoom, Rejection> {
    rooms
        .lock()
        .expect("room registry lock poisoned")
        .get(&code.to_ascii_uppercase())
        .cloned()
        .ok_or(Rejection::RoomNotFound)
}

fn bearer_token(headers: &HeaderMap) -> Result<Uuid, Rejection> {
    let value = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .ok_or(Rejection::Unauthorized)?;
    let (scheme, token) = value.split_once(' ').ok_or(Rejection::Unauthorized)?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return Err(Rejection::Unauthorized);
    }
    token.parse().map_err(|_| Rejection::Unauthorized)
}

#[derive(Serialize)]
struct ErrorBody {
    error: &'static str,
    message: &'static str,
}

impl IntoResponse for Rejection {
    fn into_response(self) -> Response {
        use StatusCode as Status;
        let (status, error, message) = match self {
            Self::InvalidName => (
                Status::BAD_REQUEST,
                "invalid_name",
                "Name must contain 1 to 32 characters and no control characters.",
            ),
            Self::RoomNotFound => (
                Status::NOT_FOUND,
                "room_not_found",
                "Room code was not found.",
            ),
            Self::Unauthorized => (
                Status::UNAUTHORIZED,
                "unauthorized",
                "A valid session token is required.",
            ),
            Self::LobbyClosed => (
                Status::CONFLICT,
                "lobby_closed",
                "This match has already started.",
            ),
            Self::RoomFull => (
                Status::CONFLICT,
                "room_full",
                "The room already has eight players.",
            ),
            Self::StaleRevision => (
                Status::CONFLICT,
                "stale_revision",
                "Refresh the room before sending another command.",
            ),
            Self::WrongRole => (
                Status::FORBIDDEN,
                "wrong_role",
                "This device cannot send this command.",
            ),
            Self::NeedPlayers => (
                Status::CONFLICT,
                "need_players",
                "At least two players must join before starting.",
            ),
            Self::WrongPhase => (
                Status::CONFLICT,
                "wrong_phase",
                "This action is unavailable in the current phase.",
            ),
            Self::NotYourTurn => (
                Status::FORBIDDEN,
                "not_your_turn",
                "Only the active player can play the selected card.",
            ),
            Self::InvalidPosition => (
                Status::BAD_REQUEST,
                "invalid_position",
                "Choose a row from 0 to 2 and a column from 0 to 3.",
            ),
            Self::RemovedPosition => (
                Status::CONFLICT,
                "removed_position",
                "That column has been removed from the layout.",
            ),
            Self::OccupiedPosition => (
                Status::CONFLICT,
                "occupied_position",
                "Choose a card that is still face down.",
            ),
            Self::RevealLimit => (
                Status::CONFLICT,
                "reveal_limit",
                "You have already revealed two cards for this round.",
            ),
            Self::MustExchange => (
                Status::CONFLICT,
                "must_exchange",
                "A card taken from the discard pile must be exchanged into your layout.",
            ),
            Self::EmptyPile => (
                Status::CONFLICT,
                "empty_pile",
                "The selected pile is empty.",
            ),
            Self::InvalidOrder => (
                Status::BAD_REQUEST,
                "invalid_order",
                "The order must list every player exactly once.",
            ),
        };
        let mut response = (status, Json(ErrorBody { error, message })).into_response();
        if self == Self::Unauthorized {
            response.headers_mut().insert(
                header::WWW_AUTHENTICATE,
                header::HeaderValue::from_static("Bearer"),
            );
        }
        response
    }
}
