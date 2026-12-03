//! The relay pairs two browsers by room and forwards their binary frames to each other
//! verbatim. The frames are end-to-end encrypted by the clients, so the relay never sees a move
//! or a name. The only frames it writes itself are small JSON text frames about presence and
//! liveness:
//!
//! - `{"t":"peers","n":1|2}` on connecting: the sockets in the room, this one included;
//! - `{"t":"join"}` and `{"t":"leave"}` when the other socket comes and goes;
//! - `{"t":"ping"}` every `ping_ms`, which the client answers with any text frame.
//!
//! A room holds two sockets, but a socket that has missed two pings gives its place to a
//! newcomer, as when a phone switches networks and its old socket has not yet timed out. A room
//! counts as active only while it forwards frames between two sockets, and a room with one
//! socket lasts minutes. A socket closes with one of the [`Close`] codes when it breaks a limit.
//!
//! Each socket asks for two subprotocols in its `Sec-WebSocket-Protocol` header: `caissa.v1`,
//! which the relay echoes, and `t.<token>`, the room's admission token, which the clients derive
//! from the key in the invite link. The relay admits a socket only to the room its token names
//! (see [`room_of`]). So someone who learns a room's name but not its key can neither join it
//! nor take the place of a socket gone silent, and the token never appears in a URL, where
//! access logs would keep it.
//!
//! Nothing one socket does costs the other socket in its room its place. A frame sent faster
//! than the rate limit is dropped rather than forwarded, and so is a frame for a socket that
//! reads too slowly to take it; the clients send again whatever goes unacknowledged. Only a
//! socket that keeps sending far past the limit is closed, and that is its own socket.
//!
//! Each client may hold a few sockets at once, counted from the request on so that many
//! upgrades at once cannot all pass the check, and may open a few rooms. A client is its address
//! as [`client_of_address`] groups it. Behind a proxy the client is whatever address the proxy
//! writes into `client_ip_header`, which is to be trusted only because the relay listens where
//! nothing but that proxy can reach it.

use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use axum::body::Bytes;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, FromRequestParts, Request, State as Shared};
use axum::http::{HeaderMap, HeaderName, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::{mpsc, oneshot};
use tokio_util::task::TaskTracker;

use crate::address::client_of_address;
use crate::protocol::{Close, PROTOCOL, room_of};

/// The relay's limits. Each one's flag is its name in kebab case, such as `--max-rooms`.
#[derive(clap::Args, Clone, Debug)]
pub struct Limits {
    /// Rooms open at once
    #[arg(long, value_name = "N", default_value_t = 3000)]
    pub max_rooms: usize,
    /// The largest frame a client may send
    #[arg(long, value_name = "N", default_value_t = 8 * 1024)]
    pub max_frame_bytes: usize,
    /// Sockets one client address may hold
    #[arg(long, value_name = "N", default_value_t = 16)]
    pub max_sockets_per_client: usize,
    /// Rooms one client address may open
    #[arg(long, value_name = "N", default_value_t = 8)]
    pub max_rooms_per_client: usize,
    /// Messages a socket may send per second on average; the rest are dropped
    #[arg(long, value_name = "N", default_value_t = 20)]
    pub rate_per_second: u64,
    /// Messages a socket may send in one burst
    #[arg(long, value_name = "N", default_value_t = 60)]
    pub rate_burst: u64,
    /// Dropped messages a socket may run up, less the rate for each second, before it is closed
    /// as a flood
    #[arg(long, value_name = "N", default_value_t = 600)]
    pub flood_messages: u64,
    /// Milliseconds between pings
    // Cloudflare cuts a WebSocket that carries nothing for 100 s.
    #[arg(long, value_name = "N", default_value_t = 25_000)]
    pub ping_ms: u64,
    /// Milliseconds a socket may stay silent before it is closed
    #[arg(long, value_name = "N", default_value_t = 70_000)]
    pub idle_socket_ms: u64,
    /// Milliseconds a socket may stay silent before a newcomer may take its place in a full
    /// room; never less than two pings
    // A live client answers every ping within a few seconds; one missed ping is no proof of a
    // dead socket, since a ping and its answer can each wait out a busy network.
    #[arg(long, value_name = "N", default_value_t = 50_000)]
    pub stale_socket_ms: u64,
    /// Milliseconds a room may forward nothing before it expires
    #[arg(long, value_name = "N", default_value_t = 2 * 60 * 60 * 1000)]
    pub idle_room_ms: u64,
    /// Milliseconds a room may hold one socket before it expires
    #[arg(long, value_name = "N", default_value_t = 10 * 60 * 1000)]
    pub lone_room_ms: u64,
    /// Bytes queued for a socket that reads too slowly past which frames for it are dropped
    // Every socket may queue this much: 6000 sockets queue at most 768 MB.
    #[arg(long, value_name = "N", default_value_t = 128 * 1024)]
    pub backpressure_bytes: usize,
}

pub struct Config {
    pub limits: Limits,
    /// Origins whose pages may connect. `*` allows any, including requests with no Origin.
    pub origins: Vec<String>,
    /// The request header a trusted proxy in front writes the client's address into.
    pub client_ip_header: Option<HeaderName>,
    /// Serve the counts as JSON at `/relay/stats`; otherwise that path answers 404.
    pub serve_stats: bool,
}

type Id = u64;

/// The tuned limits the relay runs with: durations as durations, rates as rates.
struct Rules {
    max_rooms: usize,
    max_frame_bytes: usize,
    max_sockets_per_client: usize,
    max_rooms_per_client: usize,
    rate_per_second: f64,
    rate_burst: f64,
    flood_messages: f64,
    ping: Duration,
    idle_socket: Duration,
    stale_socket: Duration,
    idle_room: Duration,
    lone_room: Duration,
    backpressure_bytes: usize,
}

impl From<&Limits> for Rules {
    fn from(l: &Limits) -> Self {
        let ms = Duration::from_millis;
        // A zero interval would spin; one millisecond is as often as anyone could mean.
        let ping = ms(l.ping_ms.max(1));
        Rules {
            max_rooms: l.max_rooms,
            max_frame_bytes: l.max_frame_bytes,
            max_sockets_per_client: l.max_sockets_per_client,
            max_rooms_per_client: l.max_rooms_per_client,
            rate_per_second: l.rate_per_second as f64,
            rate_burst: l.rate_burst as f64,
            flood_messages: l.flood_messages as f64,
            ping,
            idle_socket: ms(l.idle_socket_ms),
            stale_socket: ms(l.stale_socket_ms).max(2 * ping),
            idle_room: ms(l.idle_room_ms),
            lone_room: ms(l.lone_room_ms),
            backpressure_bytes: l.backpressure_bytes,
        }
    }
}

pub struct Relay {
    rules: Rules,
    /// None allows any origin, including a request with none.
    origins: Option<HashSet<String>>,
    client_ip_header: Option<HeaderName>,
    serve_stats: bool,
    state: Mutex<State>,
    /// Every socket's session, so that stopping can wait for each to say goodbye.
    sessions: TaskTracker,
}

#[derive(Default)]
struct State {
    rooms: HashMap<Arc<str>, Room>,
    /// Every socket from its admitted request until it closes. A socket holds its place in its
    /// client's count exactly while it is here.
    peers: HashMap<Id, Peer>,
    /// Sockets each client holds.
    per_client: HashMap<Arc<str>, usize>,
    /// Rooms each client opened, that is held the first socket of.
    rooms_of: HashMap<Arc<str>, usize>,
    /// Frames dropped, over a rate limit or for a socket that read too slowly.
    dropped: u64,
    next_id: Id,
}

struct Room {
    /// The client that opened the room, which it counts against.
    opener: Arc<str>,
    /// At most two.
    sockets: Vec<Id>,
    /// When a frame was last forwarded.
    active_at: Instant,
    /// Since when the room has held one socket, or None while it holds two.
    alone_since: Option<Instant>,
}

struct Peer {
    room: Arc<str>,
    client: Arc<str>,
    seen_at: Instant,
    bucket: Bucket,
    outbox: Outbox,
}

/// A socket's token bucket for the rate limit.
struct Bucket {
    tokens: f64,
    refilled_at: Instant,
    /// Messages dropped over the rate limit, less those the rate has paid off since.
    excess: f64,
}

impl Bucket {
    /// Charges one message: true when the bucket pays for it; false when it is dropped, and the
    /// drop is charged to the excess instead.
    fn spend(&mut self, now: Instant, rules: &Rules) -> bool {
        let refill = now.duration_since(self.refilled_at).as_secs_f64() * rules.rate_per_second;
        self.tokens = (self.tokens + refill).min(rules.rate_burst);
        self.excess = (self.excess - refill).max(0.0);
        self.refilled_at = now;
        if self.tokens >= 1.0 {
            self.tokens -= 1.0;
            return true;
        }
        self.excess += 1.0;
        false
    }
}

enum Out {
    Frame(Message),
    Close(Close, &'static str),
}

/// What is to be written to one socket, and how many forwarded bytes wait in it unwritten.
struct Outbox {
    tx: mpsc::UnboundedSender<Out>,
    queued: Arc<AtomicUsize>,
    /// Dropped with the socket's [`Peer`], which tells its session the relay is done with it.
    _departed: oneshot::Sender<()>,
}

/// The socket's session's end of its [`Outbox`].
struct Inbox {
    rx: mpsc::UnboundedReceiver<Out>,
    queued: Arc<AtomicUsize>,
    departed: oneshot::Receiver<()>,
}

impl Outbox {
    fn control(&self, text: impl Into<Utf8Bytes>) {
        let _ = self.tx.send(Out::Frame(Message::Text(text.into())));
    }

    /// Queues a frame unless the socket already has `limit` bytes waiting: a socket that reads
    /// too slowly misses the frame, as on a lossy network.
    fn forward(&self, frame: Bytes, limit: usize) -> bool {
        let len = frame.len();
        if self.queued.load(Ordering::Relaxed) + len > limit {
            return false;
        }
        self.queued.fetch_add(len, Ordering::Relaxed);
        let _ = self.tx.send(Out::Frame(Message::Binary(frame)));
        true
    }
}

const JOIN: &str = r#"{"t":"join"}"#;
const LEAVE: &str = r#"{"t":"leave"}"#;
const PING: &str = r#"{"t":"ping"}"#;

impl State {
    fn uncount(&mut self, client: &Arc<str>) {
        decrement(&mut self.per_client, client);
    }

    /// Takes a socket out of its room; false when it was not in one.
    fn leave(&mut self, id: Id, name: &Arc<str>, now: Instant) -> bool {
        let Some(room) = self.rooms.get_mut(name) else {
            return false;
        };
        let Some(at) = room.sockets.iter().position(|&s| s == id) else {
            return false;
        };
        room.sockets.remove(at);
        if room.sockets.is_empty() {
            let opener = room.opener.clone();
            self.rooms.remove(name);
            decrement(&mut self.rooms_of, &opener);
        } else {
            room.alone_since = Some(now);
            for s in &room.sockets {
                self.peers[s].outbox.control(LEAVE);
            }
        }
        true
    }

    /// Takes a socket out of its room and its client's count, once.
    fn depart(&mut self, id: Id, now: Instant) -> Option<Peer> {
        let peer = self.peers.remove(&id)?;
        self.leave(id, &peer.room, now);
        self.uncount(&peer.client);
        Some(peer)
    }

    /// Departs a socket and tells it why; what was queued for it before still goes first.
    fn close(&mut self, id: Id, code: Close, reason: &'static str, now: Instant) {
        if let Some(peer) = self.depart(id, now) {
            let _ = peer.outbox.tx.send(Out::Close(code, reason));
        }
    }

    fn may_open(&self, client: &str, rules: &Rules) -> bool {
        self.rooms_of.get(client).copied().unwrap_or(0) < rules.max_rooms_per_client
    }

    fn sockets(&self) -> usize {
        self.rooms.values().map(|r| r.sockets.len()).sum()
    }
}

fn decrement(counts: &mut HashMap<Arc<str>, usize>, key: &Arc<str>) {
    if let Some(n) = counts.get_mut(key) {
        *n -= 1;
        if *n == 0 {
            counts.remove(key);
        }
    }
}

/// A socket's place, from its admitted request on. Dropping it, whether the upgrade failed or
/// the session ended, gives the place back.
struct Seat {
    relay: Arc<Relay>,
    id: Id,
}

impl Drop for Seat {
    fn drop(&mut self) {
        self.relay.lock().depart(self.id, Instant::now());
    }
}

impl Relay {
    pub fn new(config: Config) -> Self {
        let any = config.origins.iter().any(|o| o == "*");
        Relay {
            rules: Rules::from(&config.limits),
            origins: (!any).then(|| config.origins.into_iter().collect()),
            client_ip_header: config.client_ip_header,
            serve_stats: config.serve_stats,
            state: Mutex::default(),
            sessions: TaskTracker::new(),
        }
    }

    pub fn ping_interval(&self) -> Duration {
        self.rules.ping
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Checks a request against the limits and takes the socket's place in its client's count
    /// now, before the upgrade completes.
    fn admit(
        self: &Arc<Self>,
        room: &str,
        client: String,
    ) -> Result<(Seat, Inbox), (StatusCode, &'static str)> {
        let rules = &self.rules;
        let mut s = self.lock();
        let opening = !s.rooms.contains_key(room);
        if opening && s.rooms.len() >= rules.max_rooms {
            return Err((StatusCode::SERVICE_UNAVAILABLE, "too many rooms"));
        }
        if opening && !s.may_open(&client, rules) {
            return Err((
                StatusCode::TOO_MANY_REQUESTS,
                "too many rooms from one client",
            ));
        }
        let client: Arc<str> = client.into();
        let held = s.per_client.get(&client).copied().unwrap_or(0);
        if held >= rules.max_sockets_per_client {
            return Err((StatusCode::TOO_MANY_REQUESTS, "too many sockets"));
        }
        s.per_client.insert(client.clone(), held + 1);
        let id = s.next_id;
        s.next_id += 1;
        let (tx, rx) = mpsc::unbounded_channel();
        let (departing, departed) = oneshot::channel();
        let queued = Arc::new(AtomicUsize::new(0));
        let now = Instant::now();
        let peer = Peer {
            room: room.into(),
            client,
            seen_at: now,
            bucket: Bucket {
                tokens: rules.rate_burst,
                refilled_at: now,
                excess: 0.0,
            },
            outbox: Outbox {
                tx,
                queued: queued.clone(),
                _departed: departing,
            },
        };
        s.peers.insert(id, peer);
        Ok((
            Seat {
                relay: self.clone(),
                id,
            },
            Inbox {
                rx,
                queued,
                departed,
            },
        ))
    }

    /// Puts an upgraded socket in its room, in place of a socket gone silent if it must, or
    /// closes it.
    fn open(&self, id: Id) {
        let rules = &self.rules;
        let now = Instant::now();
        let mut guard = self.lock();
        let s = &mut *guard;
        let Some(peer) = s.peers.get(&id) else {
            return;
        };
        let (name, client) = (peer.room.clone(), peer.client.clone());

        if let Some(room) = s.rooms.get(&name)
            && room.sockets.len() >= 2
        {
            let stale: Vec<Id> = (room.sockets.iter().copied())
                .filter(|other| now.duration_since(s.peers[other].seen_at) > rules.stale_socket)
                .collect();
            for other in stale {
                s.close(other, Close::Idle, "replaced", now);
            }
        }

        if !s.rooms.contains_key(&name) {
            if s.rooms.len() >= rules.max_rooms {
                return s.close(id, Close::Busy, "too many rooms", now);
            }
            if !s.may_open(&client, rules) {
                return s.close(id, Close::Busy, "too many rooms from one client", now);
            }
            *s.rooms_of.entry(client.clone()).or_default() += 1;
            let room = Room {
                opener: client,
                sockets: Vec::new(),
                active_at: now,
                alone_since: None,
            };
            s.rooms.insert(name.clone(), room);
        }

        let room = s
            .rooms
            .get_mut(&name)
            .expect("the room was just found or made");
        if room.sockets.len() >= 2 {
            return s.close(id, Close::RoomFull, "room full", now);
        }
        room.sockets.push(id);
        room.alone_since = (room.sockets.len() == 1).then_some(now);
        s.peers[&id]
            .outbox
            .control(format!(r#"{{"t":"peers","n":{}}}"#, room.sockets.len()));
        if let Some(other) = room.sockets.iter().find(|&&o| o != id) {
            s.peers[other].outbox.control(JOIN);
        }
    }

    /// Handles a text or binary frame from a socket. Text frames are the client's keepalive
    /// answers; only binary frames are forwarded.
    fn receive(&self, id: Id, binary: Option<Bytes>) {
        let rules = &self.rules;
        let now = Instant::now();
        let mut guard = self.lock();
        let s = &mut *guard;
        let Some(peer) = s.peers.get_mut(&id) else {
            return;
        };
        peer.seen_at = now;
        if !peer.bucket.spend(now, rules) {
            s.dropped += 1;
            if peer.bucket.excess > rules.flood_messages {
                s.close(id, Close::RateLimited, "flooding", now);
            }
            return;
        }
        let Some(frame) = binary else {
            return;
        };
        let Some(room) = s.rooms.get_mut(&peer.room) else {
            return;
        };
        if !room.sockets.contains(&id) {
            return;
        }
        let Some(&to) = room.sockets.iter().find(|&&o| o != id) else {
            return;
        };
        room.active_at = now;
        if !s.peers[&to].outbox.forward(frame, rules.backpressure_bytes) {
            s.dropped += 1;
        }
    }

    /// Expires rooms, closes silent sockets, and pings the rest.
    pub fn sweep(&self) {
        let rules = &self.rules;
        let now = Instant::now();
        let mut s = self.lock();
        let mut closing = Vec::new();
        for room in s.rooms.values() {
            let expired = now.duration_since(room.active_at) > rules.idle_room
                || room
                    .alone_since
                    .is_some_and(|t| now.duration_since(t) > rules.lone_room);
            for id in &room.sockets {
                let peer = &s.peers[id];
                if expired {
                    closing.push((*id, Close::Expired, "room expired"));
                } else if now.duration_since(peer.seen_at) > rules.idle_socket {
                    closing.push((*id, Close::Idle, "idle"));
                } else {
                    peer.outbox.control(PING);
                }
            }
        }
        for (id, code, reason) in closing {
            s.close(id, code, reason, now);
        }
    }

    /// Closes every socket, then waits a moment for their sessions to say goodbye.
    pub async fn stop(&self) {
        {
            let now = Instant::now();
            let mut s = self.lock();
            let ids: Vec<Id> = s.peers.keys().copied().collect();
            for id in ids {
                s.close(id, Close::GoingAway, "relay stopping", now);
            }
        }
        self.sessions.close();
        let _ = tokio::time::timeout(Duration::from_secs(2), self.sessions.wait()).await;
    }

    fn stats(&self) -> String {
        let s = self.lock();
        format!(
            r#"{{"rooms":{},"sockets":{},"dropped":{}}}"#,
            s.rooms.len(),
            s.sockets(),
            s.dropped
        )
    }

    fn allowed(&self, origin: Option<&str>) -> bool {
        match &self.origins {
            None => true,
            Some(origins) => origin.is_some_and(|o| origins.contains(o)),
        }
    }

    fn client_of(&self, headers: &HeaderMap, peer: SocketAddr) -> String {
        let proxied = (self.client_ip_header.as_ref())
            .and_then(|name| headers.get(name)?.to_str().ok())
            .map(str::trim)
            .filter(|a| !a.is_empty());
        match proxied {
            Some(address) => client_of_address(address),
            None => client_of_address(&peer.ip().to_string()),
        }
    }
}

/// The room a path names: `/relay/<room>`.
fn room_in(path: &str) -> Option<&str> {
    let room = path.strip_prefix("/relay/")?;
    let ok = (8..=64).contains(&room.len())
        && room
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    ok.then_some(room)
}

/// The admission token among a request's subprotocols, if it asks for the relay's own as well.
fn token_in(headers: &HeaderMap) -> Option<&str> {
    let offered: Vec<&str> = (headers.get_all(header::SEC_WEBSOCKET_PROTOCOL).iter())
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .map(str::trim)
        .collect();
    if !offered.contains(&PROTOCOL) {
        return None;
    }
    offered.into_iter().find_map(|p| {
        let token = p.strip_prefix("t.")?;
        let ok = (16..=64).contains(&token.len())
            && token
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
        ok.then_some(token)
    })
}

fn json(body: String) -> Response {
    ([(header::CONTENT_TYPE, "application/json")], body).into_response()
}

pub async fn handle(
    Shared(relay): Shared<Arc<Relay>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
) -> Response {
    let path = request.uri().path();
    if path == "/relay/health" {
        return json(r#"{"status":"ok"}"#.into());
    }
    if path == "/relay/stats" && relay.serve_stats {
        return json(relay.stats());
    }
    let Some(room) = room_in(path).filter(|_| request.method() == Method::GET) else {
        return (StatusCode::NOT_FOUND, "not found").into_response();
    };
    let room = room.to_owned();
    let headers = request.headers();
    let origin = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok());
    if !relay.allowed(origin) {
        return (StatusCode::FORBIDDEN, "origin not allowed").into_response();
    }
    let Some(token) = token_in(headers) else {
        return (StatusCode::FORBIDDEN, "no admission token").into_response();
    };
    if room_of(token) != room {
        return (StatusCode::FORBIDDEN, "wrong admission token").into_response();
    }
    let client = relay.client_of(headers, peer);
    let (seat, inbox) = match relay.admit(&room, client) {
        Ok(admitted) => admitted,
        Err(refusal) => return refusal.into_response(),
    };
    let (mut parts, _) = request.into_parts();
    let Ok(upgrade) = WebSocketUpgrade::from_request_parts(&mut parts, &()).await else {
        return (StatusCode::UPGRADE_REQUIRED, "expected a websocket").into_response();
    };
    let max = relay.rules.max_frame_bytes;
    upgrade
        .protocols([PROTOCOL])
        .max_frame_size(max)
        .max_message_size(max)
        // Every socket keeps its read buffer for life, and a relay's frames are small: the
        // library's default of 128 KiB would cost 50 MB per 400 sockets.
        .read_buffer_size(READ_BUFFER_BYTES)
        .on_upgrade(move |socket| {
            let session = session(seat, socket, inbox);
            relay.sessions.track_future(session)
        })
}

/// What a socket reads at a time; a larger frame grows its buffer to fit.
const READ_BUFFER_BYTES: usize = 4 * 1024;

/// How long a socket the relay closed has to take what was queued for it, the close frame
/// last, and answer, before it is cut. A socket that stopped reading would otherwise hold its
/// connection for as long as its client keeps it open.
const LINGER: Duration = Duration::from_secs(5);

/// Runs one socket from its upgrade until it closes.
async fn session(seat: Seat, socket: WebSocket, inbox: Inbox) {
    let relay = &seat.relay;
    relay.open(seat.id);
    let Inbox {
        rx,
        queued,
        departed,
    } = inbox;
    let (sink, stream) = socket.split();
    let writing = write(sink, rx, queued);
    let reading = read(relay, seat.id, stream);
    tokio::pin!(writing, reading);
    tokio::select! {
        broken = &mut reading => {
            let Some(code) = broken else {
                return;
            };
            let reason = if code == Close::TooBig { "message too big" } else { "protocol error" };
            relay.lock().close(seat.id, code, reason, Instant::now());
            let _ = tokio::time::timeout(LINGER, writing).await;
        }
        // Ends early only when a write fails, and then the connection is gone.
        () = &mut writing => {
            let _ = tokio::time::timeout(LINGER, reading).await;
        }
        _ = departed => {
            let goodbye = async {
                writing.await;
                reading.await;
            };
            let _ = tokio::time::timeout(LINGER, goodbye).await;
        }
    }
}

/// Reads frames until the socket ends; a frame that broke a rule ends it with that rule's code.
async fn read(
    relay: &Relay,
    id: Id,
    mut stream: futures_util::stream::SplitStream<WebSocket>,
) -> Option<Close> {
    while let Some(next) = stream.next().await {
        match next {
            Ok(Message::Binary(frame)) => relay.receive(id, Some(frame)),
            Ok(Message::Text(_)) => relay.receive(id, None),
            Ok(_) => {}
            Err(error) => {
                return match error.into_inner().downcast_ref::<tungstenite::Error>() {
                    Some(tungstenite::Error::Capacity(_)) => Some(Close::TooBig),
                    Some(tungstenite::Error::Protocol(_)) => Some(Close::ProtocolError),
                    _ => None,
                };
            }
        }
    }
    None
}

/// Writes what is queued for a socket until the relay closes it or lets it go.
async fn write(
    mut sink: futures_util::stream::SplitSink<WebSocket, Message>,
    mut rx: mpsc::UnboundedReceiver<Out>,
    queued: Arc<AtomicUsize>,
) {
    while let Some(out) = rx.recv().await {
        match out {
            Out::Frame(message) => {
                let forwarded = match &message {
                    Message::Binary(frame) => frame.len(),
                    _ => 0,
                };
                if sink.send(message).await.is_err() {
                    return;
                }
                queued.fetch_sub(forwarded, Ordering::Relaxed);
            }
            Out::Close(code, reason) => {
                let frame = CloseFrame {
                    code: code as u16,
                    reason: Utf8Bytes::from_static(reason),
                };
                let _ = sink.send(Message::Close(Some(frame))).await;
                return;
            }
        }
    }
}
