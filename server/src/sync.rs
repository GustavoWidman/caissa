//! The `/sync/v1` routes: an end-to-end encrypted record store for one player's devices.
//! `docs/sync.md` holds the wire format; this module checks each request against it and the
//! limits, and hands it to the [`Store`].
//!
//! Every body is JSON, and every binary value in it is unpadded base64url. Every error answers
//! `{"error":"<code>"}`. The bearer token is `<account id>.<auth token>`.
//!
//! SQLite calls block, so each request's runs on tokio's blocking pool, one at a time behind
//! the store's lock, while the relay's sockets keep the runtime's one thread.

use std::collections::HashMap;
use std::fs::File;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use axum::body::{Body, to_bytes};
use axum::extract::{ConnectInfo, Path, RawQuery, Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Extension, Router};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use webauthn_rs::prelude::{PublicKeyCredential, RegisterPublicKeyCredential};

use crate::address::client_of;
use crate::held::{Held, Refused, Unstarted};
use crate::store::{self, Created, Hash, Kept, OverQuota, PasskeyPut, Record, Store, Write};

/// Who may create an account.
#[derive(clap::ValueEnum, Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Signup {
    /// No sync: every `/sync/v1` path answers 404
    Off,
    /// A new account needs a code from `caissa invite create`
    Invite,
    /// Anyone may create an account, within `--accounts-per-hour`
    Open,
}

/// Sync's limits. Each one's flag is its name in kebab case, such as `--max-account-bytes`.
#[derive(clap::Args, Clone, Debug)]
pub struct Limits {
    /// Bytes of blobs one account may store; a push past it answers 413
    // 64 MiB holds some 30,000 games of 2 KB: a lifetime of play, on a server that keeps the
    // whole of every account on its disk.
    #[arg(long, value_name = "N", default_value_t = 64 * 1024 * 1024)]
    pub max_account_bytes: u64,
    /// Bytes one blob may hold
    // A game of 600 plies with clocks is about 10 KB of JSON; 64 KiB leaves room for any game
    // and keeps a page of changes small.
    #[arg(long, value_name = "N", default_value_t = 64 * 1024)]
    pub max_blob_bytes: usize,
    /// Bytes one request's body may hold; never less than one write of the largest blob
    // A push of 200 games of 1 KB is about 300 KB of JSON.
    #[arg(long, value_name = "N", default_value_t = 1024 * 1024)]
    pub max_request_bytes: usize,
    /// Requests one client address may make per second on average; the rest answer 429
    // A sync is a few requests every few minutes; a first sync of a long history is a few
    // dozen at once, which the burst takes. Players behind one NAT share the address.
    #[arg(long, value_name = "N", default_value_t = 10)]
    pub requests_per_second: u64,
    /// Requests one client address may make in one burst
    #[arg(long, value_name = "N", default_value_t = 120)]
    pub request_burst: u64,
    /// Accounts one client address may create per hour with `--signup open`
    // A player creates one account, and one more each time a lost server is restored from a
    // device; a household behind one address creates a few.
    #[arg(long, value_name = "N", default_value_t = 5)]
    pub accounts_per_hour: u32,
}

/// The most records and blob bytes one page of changes holds, so a page stays a bounded
/// response whatever the account holds.
const PAGE_RECORDS: usize = 1000;
const PAGE_BYTES: usize = 1024 * 1024;
/// A wrapped sync key is a nonce, 32 bytes and a tag: about 60 bytes.
const MAX_WRAPPED_BYTES: usize = 256;
/// Passkeys one account may hold; each is one credential on one password manager.
const MAX_PASSKEYS: usize = 20;
/// Length of an invite code: 20 characters of a 32-letter alphabet, 100 bits.
pub const INVITE_LENGTH: usize = 20;
/// The letters of an invite code: no 0, 1, l or o, which read alike.
pub const INVITE_ALPHABET: &[u8; 32] = b"abcdefghijkmnpqrstuvwxyz23456789";

pub struct Config {
    pub signup: Signup,
    pub limits: Limits,
    pub client_ip_header: Option<HeaderName>,
    pub held: Held,
}

pub struct Sync {
    signup: Signup,
    limits: Limits,
    client_ip_header: Option<HeaderName>,
    store: Arc<Mutex<Store>>,
    held: Arc<Held>,
    meters: Mutex<HashMap<String, Meter>>,
    /// The database's lock, held while the server runs; see [`store::lock`].
    _lock: Option<File>,
}

/// One client address's allowance.
struct Meter {
    tokens: f64,
    refilled_at: Instant,
    /// When the client created each account in the last hour.
    created: Vec<Instant>,
}

impl Meter {
    /// The client's meter, a full one for a client not seen lately.
    fn of<'a>(
        meters: &'a mut HashMap<String, Meter>,
        client: &str,
        burst: f64,
        now: Instant,
    ) -> &'a mut Meter {
        meters.entry(client.to_owned()).or_insert(Meter {
            tokens: burst,
            refilled_at: now,
            created: Vec::new(),
        })
    }
}

const HOUR: Duration = Duration::from_secs(60 * 60);

impl Sync {
    pub fn new(config: Config, store: Store, lock: Option<File>) -> Self {
        Sync {
            signup: config.signup,
            limits: config.limits,
            client_ip_header: config.client_ip_header,
            store: Arc::new(Mutex::new(store)),
            held: Arc::new(config.held),
            meters: Mutex::default(),
            _lock: lock,
        }
    }

    fn meters(&self) -> MutexGuard<'_, HashMap<String, Meter>> {
        self.meters.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Charges one request to `client`; on refusal, the seconds until it may try again.
    fn spend(&self, client: &str, now: Instant) -> Result<(), u64> {
        let (rate, burst) = (
            self.limits.requests_per_second as f64,
            self.limits.request_burst as f64,
        );
        let mut meters = self.meters();
        let meter = Meter::of(&mut meters, client, burst, now);
        let refill = now.duration_since(meter.refilled_at).as_secs_f64() * rate;
        meter.tokens = (meter.tokens + refill).min(burst);
        meter.refilled_at = now;
        if meter.tokens >= 1.0 {
            meter.tokens -= 1.0;
            return Ok(());
        }
        let wait = if rate > 0.0 {
            ((1.0 - meter.tokens) / rate).ceil() as u64
        } else {
            HOUR.as_secs()
        };
        Err(wait.max(1))
    }

    /// Takes one of `client`'s account creations for the hour, or none is left.
    fn reserve_account(&self, client: &str, now: Instant) -> bool {
        let burst = self.limits.request_burst as f64;
        let mut meters = self.meters();
        let meter = Meter::of(&mut meters, client, burst, now);
        meter.created.retain(|&at| now.duration_since(at) < HOUR);
        if meter.created.len() >= self.limits.accounts_per_hour as usize {
            return false;
        }
        meter.created.push(now);
        true
    }

    /// Gives back a creation [`Sync::reserve_account`] took for an account that was not made.
    fn release_account(&self, client: &str) {
        if let Some(meter) = self.meters().get_mut(client) {
            meter.created.pop();
        }
    }

    /// Forgets each client that is back to a full allowance and created no account this hour,
    /// and each passkey challenge past its time.
    pub fn sweep(&self) {
        self.held.sweep(tokio::time::Instant::now());
        let now = Instant::now();
        let (rate, burst) = (
            self.limits.requests_per_second as f64,
            self.limits.request_burst as f64,
        );
        self.meters().retain(|_, meter| {
            meter.created.retain(|&at| now.duration_since(at) < HOUR);
            let tokens = meter.tokens + now.duration_since(meter.refilled_at).as_secs_f64() * rate;
            tokens < burst || !meter.created.is_empty()
        });
    }

    /// Runs `work` against the store on the blocking pool.
    async fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce(&mut Store) -> store::Result<T> + Send + 'static,
    ) -> Result<T, Failure> {
        let store = self.store.clone();
        let done = tokio::task::spawn_blocking(move || {
            let mut store = store.lock().unwrap_or_else(|p| p.into_inner());
            work(&mut store)
        })
        .await;
        match done {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(error)) => {
                eprintln!("caissa: sync: {error}");
                Err(Failure::INTERNAL)
            }
            Err(error) => {
                eprintln!("caissa: sync: {error}");
                Err(Failure::INTERNAL)
            }
        }
    }

    /// Runs `work` for the account the request's bearer token names, or answers 401.
    async fn authed<T: Send + 'static>(
        &self,
        who: Bearer,
        work: impl FnOnce(&mut Store, &str) -> store::Result<T> + Send + 'static,
    ) -> Result<T, Failure> {
        self.run(move |store| {
            if !store.authenticate(&who.account, &who.auth_hash)? {
                return Ok(Err(Failure::UNAUTHORIZED));
            }
            work(store, &who.account).map(Ok)
        })
        .await?
    }
}

/// An error answer: a status and the code in `{"error":"<code>"}`.
#[derive(Debug)]
pub struct Failure(StatusCode, &'static str);

impl Failure {
    const BAD_REQUEST: Failure = Failure(StatusCode::BAD_REQUEST, "bad_request");
    const UNAUTHORIZED: Failure = Failure(StatusCode::UNAUTHORIZED, "unauthorized");
    const NOT_FOUND: Failure = Failure(StatusCode::NOT_FOUND, "not_found");
    const PASSKEY_REFUSED: Failure = Failure(StatusCode::FORBIDDEN, "passkey_refused");
    const INTERNAL: Failure = Failure(StatusCode::INTERNAL_SERVER_ERROR, "internal");
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let body = format!(r#"{{"error":"{}"}}"#, self.1);
        let mut response = (self.0, json_type(), body).into_response();
        if self.0 == StatusCode::UNAUTHORIZED {
            let challenge = HeaderValue::from_static("Bearer");
            response
                .headers_mut()
                .insert(header::WWW_AUTHENTICATE, challenge);
        }
        response
    }
}

fn json_type() -> [(HeaderName, HeaderValue); 1] {
    [(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    )]
}

fn json(status: StatusCode, value: &impl Serialize) -> Response {
    let body = serde_json::to_vec(value).expect("a response serializes");
    (status, json_type(), body).into_response()
}

/// The `/sync/v1` routes, or none when signup is off, so that every such path falls through to
/// the server's 404.
pub fn router(sync: Option<Arc<Sync>>) -> Router {
    let Some(sync) = sync else {
        return Router::new();
    };
    Router::new()
        .route("/sync/v1", get(mode))
        .route("/sync/v1/accounts", post(create_account))
        .route("/sync/v1/changes", get(changes))
        .route("/sync/v1/push", post(push))
        .route(
            "/sync/v1/passkeys",
            get(list_passkeys).post(add_held_passkey),
        )
        .route("/sync/v1/passkeys/registrations", post(start_registration))
        .route("/sync/v1/passkeys/sign-ins", post(start_sign_in))
        .route(
            "/sync/v1/passkeys/assertions",
            post(sign_in_with_held_passkey),
        )
        .route(
            "/sync/v1/passkeys/{hash}",
            get(get_passkey).put(put_passkey).delete(delete_passkey),
        )
        .route("/sync/v1/account", delete(delete_account))
        .layer(middleware::from_fn_with_state(sync.clone(), meter))
        .with_state(sync)
}

/// The client address a request counts against.
#[derive(Clone)]
struct Client(String);

async fn meter(
    State(sync): State<Arc<Sync>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    mut request: Request,
    next: Next,
) -> Response {
    let client = client_of(request.headers(), peer, sync.client_ip_header.as_ref());
    if let Err(wait) = sync.spend(&client, Instant::now()) {
        let mut response =
            Failure(StatusCode::TOO_MANY_REQUESTS, "too_many_requests").into_response();
        response
            .headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from(wait));
        return response;
    }
    request.extensions_mut().insert(Client(client));
    next.run(request).await
}

/// The account and auth token a request's `Authorization: Bearer <id>.<auth>` names.
struct Bearer {
    account: String,
    auth_hash: Hash,
}

impl Bearer {
    fn of(headers: &HeaderMap) -> Result<Bearer, Failure> {
        let value = headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or(Failure::UNAUTHORIZED)?;
        let token = value.strip_prefix("Bearer ").ok_or(Failure::UNAUTHORIZED)?;
        let (account, auth) = token.trim().split_once('.').ok_or(Failure::UNAUTHORIZED)?;
        let _: [u8; 16] = decode(account).ok_or(Failure::UNAUTHORIZED)?;
        let auth: [u8; 32] = decode(auth).ok_or(Failure::UNAUTHORIZED)?;
        Ok(Bearer {
            account: account.to_owned(),
            auth_hash: Sha256::digest(auth).into(),
        })
    }
}

/// Decodes unpadded base64url of exactly `N` bytes; anything else, padding and stray trailing
/// bits included, is no value.
fn decode<const N: usize>(text: &str) -> Option<[u8; N]> {
    URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()
}

fn encode(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

/// Reads and parses a JSON body of at most `limit` bytes.
async fn body<T: for<'de> Deserialize<'de>>(body: Body, limit: usize) -> Result<T, Failure> {
    let bytes = to_bytes(body, limit)
        .await
        .map_err(|_| Failure(StatusCode::PAYLOAD_TOO_LARGE, "request_too_large"))?;
    serde_json::from_slice(&bytes).map_err(|_| Failure::BAD_REQUEST)
}

/// The SHA-256 of an invite code, spelled as a person might type it: any case, with dashes or
/// spaces.
pub fn invite_hash(code: &str) -> Hash {
    let normal: String = code
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_lowercase())
        .collect();
    Sha256::digest(normal.as_bytes()).into()
}

/// A new invite code, in groups of five: `abcde-fghij-kmnpq-rstuv`.
pub fn new_invite_code() -> String {
    let bytes: [u8; INVITE_LENGTH] = store::random();
    let letters: Vec<char> = bytes
        .iter()
        .map(|b| INVITE_ALPHABET[(b % 32) as usize] as char)
        .collect();
    letters
        .chunks(5)
        .map(|group| group.iter().collect::<String>())
        .collect::<Vec<_>>()
        .join("-")
}

#[derive(Serialize)]
struct Mode {
    signup: Signup,
}

async fn mode(State(sync): State<Arc<Sync>>) -> Response {
    json(
        StatusCode::OK,
        &Mode {
            signup: sync.signup,
        },
    )
}

#[derive(Deserialize)]
struct NewAccount {
    id: String,
    auth: String,
    invite: Option<String>,
}

#[derive(Serialize)]
struct AccountOut {
    epoch: String,
}

async fn create_account(
    State(sync): State<Arc<Sync>>,
    Extension(Client(client)): Extension<Client>,
    request: Body,
) -> Result<Response, Failure> {
    let new: NewAccount = body(request, sync.limits.max_request_bytes).await?;
    let _: [u8; 16] = decode(&new.id).ok_or(Failure::BAD_REQUEST)?;
    let auth: [u8; 32] = decode(&new.auth).ok_or(Failure::BAD_REQUEST)?;
    let auth_hash: Hash = Sha256::digest(auth).into();
    let invite = match sync.signup {
        Signup::Invite => {
            let code = new.invite.as_deref().filter(|c| !c.trim().is_empty());
            Some(invite_hash(
                code.ok_or(Failure(StatusCode::FORBIDDEN, "invite_required"))?,
            ))
        }
        _ => None,
    };
    let metered = sync.signup == Signup::Open;
    if metered && !sync.reserve_account(&client, Instant::now()) {
        return Err(Failure(StatusCode::TOO_MANY_REQUESTS, "too_many_accounts"));
    }
    let id = new.id;
    let created = sync
        .run(move |store| store.create_account(&id, &auth_hash, invite.as_ref(), store::now()))
        .await;
    if metered && !matches!(created, Ok(Created::New(_))) {
        sync.release_account(&client);
    }
    match created? {
        Created::New(epoch) => Ok(json(
            StatusCode::CREATED,
            &AccountOut {
                epoch: encode(&epoch),
            },
        )),
        Created::Existing(epoch) => Ok(json(
            StatusCode::OK,
            &AccountOut {
                epoch: encode(&epoch),
            },
        )),
        Created::Taken => Err(Failure(StatusCode::CONFLICT, "account_exists")),
        Created::BadInvite => Err(Failure(StatusCode::FORBIDDEN, "invite_invalid")),
    }
}

#[derive(Serialize)]
struct RecordOut {
    name: String,
    rev: i64,
    seq: i64,
    blob: Option<String>,
}

impl From<Record> for RecordOut {
    fn from(r: Record) -> Self {
        RecordOut {
            name: encode(&r.name),
            rev: r.rev,
            seq: r.seq,
            blob: r.blob.as_deref().map(encode),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PageOut {
    epoch: String,
    seq: i64,
    next: i64,
    bytes: i64,
    max_bytes: u64,
    records: Vec<RecordOut>,
}

async fn changes(
    State(sync): State<Arc<Sync>>,
    headers: HeaderMap,
    RawQuery(query): RawQuery,
) -> Result<Response, Failure> {
    let who = Bearer::of(&headers)?;
    let since = since_in(query.as_deref()).ok_or(Failure::BAD_REQUEST)?;
    let page = sync
        .authed(who, move |store, account| {
            store.changes(account, since, PAGE_RECORDS, PAGE_BYTES)
        })
        .await?;
    Ok(json(
        StatusCode::OK,
        &PageOut {
            epoch: encode(&page.epoch),
            seq: page.seq,
            next: page.next,
            bytes: page.bytes,
            max_bytes: sync.limits.max_account_bytes,
            records: page.records.into_iter().map(RecordOut::from).collect(),
        },
    ))
}

/// The `since` of a query string, a whole number from 0: `since=42`.
fn since_in(query: Option<&str>) -> Option<i64> {
    let value = query?
        .split('&')
        .find_map(|pair| pair.strip_prefix("since="))?;
    if value.is_empty() || !value.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    value.parse().ok()
}

#[derive(Deserialize)]
struct PushIn {
    writes: Vec<WriteIn>,
}

#[derive(Deserialize)]
struct WriteIn {
    name: String,
    base: i64,
    blob: String,
}

#[derive(Serialize)]
struct AcceptedOut {
    name: String,
    rev: i64,
    seq: i64,
}

#[derive(Serialize)]
struct PushOut {
    epoch: String,
    accepted: Vec<AcceptedOut>,
    rejected: Vec<RecordOut>,
}

async fn push(
    State(sync): State<Arc<Sync>>,
    headers: HeaderMap,
    request: Body,
) -> Result<Response, Failure> {
    let who = Bearer::of(&headers)?;
    let input: PushIn = body(request, sync.limits.max_request_bytes).await?;
    let mut writes = Vec::with_capacity(input.writes.len());
    for write in input.writes {
        let name = decode(&write.name).ok_or(Failure::BAD_REQUEST)?;
        let blob = URL_SAFE_NO_PAD
            .decode(&write.blob)
            .map_err(|_| Failure::BAD_REQUEST)?;
        if write.base < 0 || blob.is_empty() {
            return Err(Failure::BAD_REQUEST);
        }
        if blob.len() > sync.limits.max_blob_bytes {
            return Err(Failure(StatusCode::PAYLOAD_TOO_LARGE, "blob_too_large"));
        }
        writes.push(Write {
            name,
            base: write.base,
            blob,
        });
    }
    let max = i64::try_from(sync.limits.max_account_bytes).unwrap_or(i64::MAX);
    let pushed = sync
        .authed(who, move |store, account| store.push(account, &writes, max))
        .await?
        .map_err(|OverQuota| Failure(StatusCode::PAYLOAD_TOO_LARGE, "account_full"))?;
    Ok(json(
        StatusCode::OK,
        &PushOut {
            epoch: encode(&pushed.epoch),
            accepted: (pushed.accepted.into_iter())
                .map(|a| AcceptedOut {
                    name: encode(&a.name),
                    rev: a.rev,
                    seq: a.seq,
                })
                .collect(),
            rejected: pushed.rejected.into_iter().map(RecordOut::from).collect(),
        },
    ))
}

#[derive(Serialize, Deserialize)]
struct Wrapped {
    wrapped: String,
}

fn passkey_hash(hash: &str) -> Result<Hash, Failure> {
    decode(hash).ok_or(Failure::NOT_FOUND)
}

async fn get_passkey(
    State(sync): State<Arc<Sync>>,
    Path(hash): Path<String>,
) -> Result<Response, Failure> {
    let hash = passkey_hash(&hash)?;
    let wrapped = sync.run(move |store| store.passkey(&hash)).await?;
    let wrapped = wrapped.ok_or(Failure::NOT_FOUND)?;
    Ok(json(
        StatusCode::OK,
        &Wrapped {
            wrapped: encode(&wrapped),
        },
    ))
}

async fn put_passkey(
    State(sync): State<Arc<Sync>>,
    Path(hash): Path<String>,
    headers: HeaderMap,
    request: Body,
) -> Result<Response, Failure> {
    let who = Bearer::of(&headers)?;
    let hash = passkey_hash(&hash)?;
    let input: Wrapped = body(request, sync.limits.max_request_bytes).await?;
    let wrapped = URL_SAFE_NO_PAD
        .decode(&input.wrapped)
        .map_err(|_| Failure::BAD_REQUEST)?;
    if wrapped.is_empty() || wrapped.len() > MAX_WRAPPED_BYTES {
        return Err(Failure::BAD_REQUEST);
    }
    let put = sync
        .authed(who, move |store, account| {
            store.put_passkey(
                account,
                &hash,
                &Kept::Wrapped(wrapped),
                MAX_PASSKEYS,
                store::now(),
            )
        })
        .await?;
    passkey_put(put)?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

fn passkey_put(put: PasskeyPut) -> Result<(), Failure> {
    match put {
        PasskeyPut::Stored => Ok(()),
        PasskeyPut::Taken => Err(Failure(StatusCode::CONFLICT, "passkey_taken")),
        PasskeyPut::Full => Err(Failure(StatusCode::CONFLICT, "too_many_passkeys")),
    }
}

#[derive(Serialize)]
struct ListedOut {
    hash: String,
    held: bool,
    created: i64,
}

#[derive(Serialize)]
struct PasskeysOut {
    passkeys: Vec<ListedOut>,
}

async fn list_passkeys(
    State(sync): State<Arc<Sync>>,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    let who = Bearer::of(&headers)?;
    let listed = sync
        .authed(who, |store, account| store.passkeys(account))
        .await?;
    let passkeys = (listed.into_iter())
        .map(|p| ListedOut {
            hash: encode(&p.hash),
            held: p.held,
            created: p.created_at,
        })
        .collect();
    Ok(json(StatusCode::OK, &PasskeysOut { passkeys }))
}

#[derive(Serialize)]
struct ChallengeOut {
    challenge: String,
}

fn challenge(started: Result<Vec<u8>, Unstarted>) -> Result<Response, Failure> {
    match started {
        Ok(challenge) => Ok(json(
            StatusCode::OK,
            &ChallengeOut {
                challenge: encode(&challenge),
            },
        )),
        Err(Unstarted::Origin) => Err(Failure::NOT_FOUND),
        Err(Unstarted::Full) => Err(Failure(StatusCode::TOO_MANY_REQUESTS, "too_many_requests")),
    }
}

fn origin(headers: &HeaderMap) -> Option<String> {
    let origin = headers.get(header::ORIGIN)?.to_str().ok()?;
    Some(origin.to_owned())
}

async fn start_registration(
    State(sync): State<Arc<Sync>>,
    Extension(Client(client)): Extension<Client>,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    let who = Bearer::of(&headers)?;
    let origin = origin(&headers);
    let held = sync.held.clone();
    let now = tokio::time::Instant::now();
    let started = sync
        .authed(who, move |_, account| {
            Ok(held.start_registration(origin.as_deref(), account, &client, now))
        })
        .await?;
    challenge(started)
}

async fn start_sign_in(
    State(sync): State<Arc<Sync>>,
    Extension(Client(client)): Extension<Client>,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    let origin = origin(&headers);
    let now = tokio::time::Instant::now();
    challenge(sync.held.start_sign_in(origin.as_deref(), &client, now))
}

#[derive(Deserialize)]
struct NewHeldPasskey {
    challenge: String,
    key: String,
    credential: RegisterPublicKeyCredential,
}

#[derive(Serialize)]
struct HashOut {
    hash: String,
}

async fn add_held_passkey(
    State(sync): State<Arc<Sync>>,
    headers: HeaderMap,
    request: Body,
) -> Result<Response, Failure> {
    let who = Bearer::of(&headers)?;
    let input: NewHeldPasskey = body(request, sync.limits.max_request_bytes).await?;
    let key: [u8; 32] = decode(&input.key).ok_or(Failure::BAD_REQUEST)?;
    let challenge = URL_SAFE_NO_PAD
        .decode(&input.challenge)
        .map_err(|_| Failure::BAD_REQUEST)?;
    let held = sync.held.clone();
    let now = tokio::time::Instant::now();
    let added = sync
        .authed(who, move |store, account| {
            let Ok((hash, kept)) = held.register(&challenge, account, &key, &input.credential, now)
            else {
                return Ok(Err(Failure::PASSKEY_REFUSED));
            };
            let put = store.put_passkey(account, &hash, &kept, MAX_PASSKEYS, store::now())?;
            Ok(passkey_put(put).map(|()| hash))
        })
        .await??;
    Ok(json(
        StatusCode::CREATED,
        &HashOut {
            hash: encode(&added),
        },
    ))
}

#[derive(Deserialize)]
struct Assertion {
    challenge: String,
    credential: PublicKeyCredential,
}

#[derive(Serialize)]
struct KeyOut {
    key: String,
}

async fn sign_in_with_held_passkey(
    State(sync): State<Arc<Sync>>,
    request: Body,
) -> Result<Response, Failure> {
    let input: Assertion = body(request, sync.limits.max_request_bytes).await?;
    let challenge = URL_SAFE_NO_PAD
        .decode(&input.challenge)
        .map_err(|_| Failure::BAD_REQUEST)?;
    let held = sync.held.clone();
    let now = tokio::time::Instant::now();
    let key = sync
        .run(move |store| held.sign_in(store, &challenge, &input.credential, now))
        .await?
        .map_err(|Refused| Failure::PASSKEY_REFUSED)?;
    Ok(json(StatusCode::OK, &KeyOut { key: encode(&key) }))
}

async fn delete_passkey(
    State(sync): State<Arc<Sync>>,
    Path(hash): Path<String>,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    let who = Bearer::of(&headers)?;
    let hash = passkey_hash(&hash)?;
    let removed = sync
        .authed(who, move |store, account| {
            store.delete_passkey(account, &hash)
        })
        .await?;
    if !removed {
        return Err(Failure::NOT_FOUND);
    }
    Ok(StatusCode::NO_CONTENT.into_response())
}

async fn delete_account(
    State(sync): State<Arc<Sync>>,
    headers: HeaderMap,
) -> Result<Response, Failure> {
    let who = Bearer::of(&headers)?;
    sync.authed(who, |store, account| store.delete_account(account))
        .await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

#[cfg(test)]
mod tests;
