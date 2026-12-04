use std::net::SocketAddr;
use std::path::PathBuf;

use axum::body::Body;
use axum::extract::connect_info::MockConnectInfo;
use axum::http::{Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;

use super::*;
use crate::held::{Held, ServerKeys};
use crate::store::{self, Store};

mod authenticator;
mod server_held;

/// A directory of its own under the system's temporary directory, removed when dropped.
struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Scratch {
        let name = format!("caissa-test-{}", hex(&store::random::<8>()));
        let dir = std::env::temp_dir().join(name);
        std::fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn limits() -> Limits {
    Limits {
        max_account_bytes: 64 * 1024 * 1024,
        max_blob_bytes: 64 * 1024,
        max_request_bytes: 1024 * 1024,
        requests_per_second: 1000,
        request_burst: 100_000,
        accounts_per_hour: 5,
    }
}

/// The site the test server's pages come from.
const ORIGIN: &str = "https://caissa.test";

/// One server key, in the key file's format.
fn server_key() -> String {
    encode(&store::random::<32>())
}

/// Sync's passkeys for [`ORIGIN`], sealed under `keys`.
fn held(keys: &str) -> Held {
    Held::new(&[ORIGIN.into()], ServerKeys::parse(keys).unwrap())
}

struct Server {
    app: Router,
    db: PathBuf,
    _dir: Scratch,
}

fn server(signup: Signup, limits: Limits) -> Server {
    let dir = Scratch::new();
    let db = dir.0.join("caissa.db");
    let store = Store::open(&db).unwrap();
    let sync = Sync::new(
        Config {
            signup,
            limits,
            client_ip_header: Some(HeaderName::from_static("x-real-ip")),
            held: held(&server_key()),
        },
        store,
        None,
    );
    Server {
        app: router(Some(Arc::new(sync))),
        db,
        _dir: dir,
    }
}

struct Account {
    id: String,
    auth: String,
}

impl Account {
    fn new() -> Account {
        Account {
            id: encode(&store::random::<16>()),
            auth: encode(&store::random::<32>()),
        }
    }

    fn bearer(&self) -> String {
        format!("Bearer {}.{}", self.id, self.auth)
    }
}

fn name(n: u8) -> String {
    encode(&[n; 16])
}

fn blob(text: &str) -> String {
    encode(text.as_bytes())
}

struct Call<'a> {
    method: Method,
    path: &'a str,
    bearer: Option<String>,
    body: Option<Vec<u8>>,
    client: &'a str,
    /// The page's origin, which a browser sends with every POST.
    origin: Option<&'a str>,
}

impl Server {
    async fn call(&self, call: Call<'_>) -> (StatusCode, Value, HeaderMap) {
        let mut request = Request::builder()
            .method(call.method)
            .uri(call.path)
            .header("x-real-ip", call.client);
        if let Some(bearer) = call.bearer {
            request = request.header(header::AUTHORIZATION, bearer);
        }
        if let Some(origin) = call.origin {
            request = request.header(header::ORIGIN, origin);
        }
        let request = request
            .body(call.body.map(Body::from).unwrap_or_default())
            .unwrap();
        let response = (self.app.clone())
            .layer(MockConnectInfo(SocketAddr::from(([127, 0, 0, 1], 1))))
            .oneshot(request)
            .await
            .unwrap();
        let status = response.status();
        let headers = response.headers().clone();
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        let value = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap()
        };
        (status, value, headers)
    }

    async fn send(
        &self,
        method: Method,
        path: &str,
        who: Option<&Account>,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let (status, value, _) = self
            .call(Call {
                method,
                path,
                bearer: who.map(Account::bearer),
                body: body.map(|b| b.to_string().into_bytes()),
                client: "198.51.100.1",
                origin: Some(ORIGIN),
            })
            .await;
        (status, value)
    }

    async fn create(&self, who: &Account, invite: Option<&str>) -> (StatusCode, Value) {
        let body = json!({ "id": who.id, "auth": who.auth, "invite": invite });
        self.send(Method::POST, "/sync/v1/accounts", None, Some(body))
            .await
    }

    async fn account(&self) -> Account {
        let who = Account::new();
        let (status, _) = self.create(&who, None).await;
        assert_eq!(status, StatusCode::CREATED);
        who
    }

    async fn push(&self, who: &Account, writes: Value) -> (StatusCode, Value) {
        let body = json!({ "writes": writes });
        self.send(Method::POST, "/sync/v1/push", Some(who), Some(body))
            .await
    }

    async fn changes(&self, who: &Account, since: i64) -> (StatusCode, Value) {
        let path = format!("/sync/v1/changes?since={since}");
        self.send(Method::GET, &path, Some(who), None).await
    }

    /// Every page from `since` until the device has caught up, as a device reads them.
    async fn pull(&self, who: &Account, mut since: i64) -> Vec<Value> {
        let mut records = Vec::new();
        loop {
            let (status, page) = self.changes(who, since).await;
            assert_eq!(status, StatusCode::OK);
            records.extend(page["records"].as_array().unwrap().iter().cloned());
            since = page["next"].as_i64().unwrap();
            if since >= page["seq"].as_i64().unwrap() {
                return records;
            }
        }
    }

    fn invite(&self, uses: i64, expires_at: Option<i64>) -> String {
        let code = new_invite_code();
        let mut store = Store::open(&self.db).unwrap();
        (store.create_invite(&invite_hash(&code), uses, expires_at, store::now())).unwrap();
        code
    }
}

#[tokio::test]
async fn answers_404_on_every_sync_path_with_signup_off() {
    for (method, path) in [
        (Method::GET, "/sync/v1"),
        (Method::POST, "/sync/v1/accounts"),
        (Method::GET, "/sync/v1/changes?since=0"),
        (Method::POST, "/sync/v1/push"),
        (Method::GET, "/sync/v1/passkeys/x"),
        (Method::DELETE, "/sync/v1/account"),
    ] {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .body(Body::empty())
            .unwrap();
        let response = router(None).oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
    }
}

#[tokio::test]
async fn tells_its_signup_mode() {
    for (signup, text) in [(Signup::Invite, "invite"), (Signup::Open, "open")] {
        let s = server(signup, limits());
        let (status, body) = s.send(Method::GET, "/sync/v1", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body, json!({ "signup": text }));
    }
}

#[tokio::test]
async fn creates_an_account_in_invite_mode_only_with_a_live_invite() {
    let s = server(Signup::Invite, limits());
    let twice = s.invite(2, None);

    let (status, body) = s.create(&Account::new(), None).await;
    assert_eq!(
        (status, body),
        (StatusCode::FORBIDDEN, json!({ "error": "invite_required" }))
    );
    let (status, body) = s
        .create(&Account::new(), Some("aaaaa-aaaaa-aaaaa-aaaaa"))
        .await;
    assert_eq!(
        (status, body),
        (StatusCode::FORBIDDEN, json!({ "error": "invite_invalid" }))
    );

    let first = Account::new();
    let (status, body) = s.create(&first, Some(&twice)).await;
    assert_eq!(status, StatusCode::CREATED);
    let epoch = body["epoch"].as_str().unwrap().to_owned();
    assert_eq!(decode::<16>(&epoch).map(|_| ()), Some(()));

    // A retried create meets its own account and spends no use of the invite.
    let (status, body) = s.create(&first, Some(&twice)).await;
    assert_eq!(
        (status, body["epoch"].as_str()),
        (StatusCode::OK, Some(&*epoch))
    );

    // Typed by hand: upper case, spaces for dashes.
    let typed = twice.to_uppercase().replace('-', " ");
    assert_eq!(
        s.create(&Account::new(), Some(&typed)).await.0,
        StatusCode::CREATED
    );
    let (status, body) = s.create(&Account::new(), Some(&twice)).await;
    assert_eq!(
        (status, body),
        (StatusCode::FORBIDDEN, json!({ "error": "invite_invalid" }))
    );

    let expired = s.invite(5, Some(store::now() - 1));
    assert_eq!(
        s.create(&Account::new(), Some(&expired)).await.0,
        StatusCode::FORBIDDEN
    );
    let later = s.invite(1, Some(store::now() + 60));
    assert_eq!(
        s.create(&Account::new(), Some(&later)).await.0,
        StatusCode::CREATED
    );

    let invites = Store::open(&s.db).unwrap().invites().unwrap();
    let left: Vec<i64> = invites.iter().map(|i| i.uses_left).collect();
    assert_eq!(left.iter().sum::<i64>(), 5, "{left:?}");
}

#[tokio::test]
async fn refuses_an_account_id_taken_with_another_token() {
    let s = server(Signup::Open, limits());
    let first = s.account().await;
    let thief = Account {
        id: first.id.clone(),
        auth: Account::new().auth,
    };
    let (status, body) = s.create(&thief, None).await;
    assert_eq!(
        (status, body),
        (StatusCode::CONFLICT, json!({ "error": "account_exists" }))
    );
}

#[tokio::test]
async fn caps_the_accounts_one_address_creates_in_open_mode() {
    let s = server(
        Signup::Open,
        Limits {
            accounts_per_hour: 2,
            ..limits()
        },
    );
    let create = |client: &'static str| {
        let who = Account::new();
        let body = json!({ "id": who.id, "auth": who.auth }).to_string();
        s.call(Call {
            method: Method::POST,
            path: "/sync/v1/accounts",
            bearer: None,
            body: Some(body.into_bytes()),
            client,
            origin: None,
        })
    };
    assert_eq!(create("198.51.100.7").await.0, StatusCode::CREATED);
    assert_eq!(create("198.51.100.7").await.0, StatusCode::CREATED);
    let (status, body, _) = create("198.51.100.7").await;
    assert_eq!(
        (status, body),
        (
            StatusCode::TOO_MANY_REQUESTS,
            json!({ "error": "too_many_accounts" })
        )
    );
    // Another address, and another address in the same IPv6 /56 counts as the first.
    assert_eq!(create("2001:db8:1:200::1").await.0, StatusCode::CREATED);
    assert_eq!(create("2001:db8:1:2ff::9").await.0, StatusCode::CREATED);
    assert_eq!(
        create("2001:db8:1:200::5").await.0,
        StatusCode::TOO_MANY_REQUESTS
    );
}

#[tokio::test]
async fn answers_401_to_an_unknown_account_or_a_wrong_token() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let stranger = Account::new();
    let wrong = Account {
        id: who.id.clone(),
        auth: Account::new().auth,
    };
    for account in [&stranger, &wrong] {
        let (status, body) = s.changes(account, 0).await;
        assert_eq!(
            (status, body),
            (StatusCode::UNAUTHORIZED, json!({ "error": "unauthorized" }))
        );
        let (status, _) = s.push(account, json!([])).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    for bearer in [
        "",
        "Bearer",
        "Bearer x.y",
        "Basic abc",
        &format!("Bearer {}", who.auth),
    ] {
        let (status, _, headers) = s
            .call(Call {
                method: Method::GET,
                path: "/sync/v1/changes?since=0",
                bearer: Some(bearer.to_owned()),
                body: None,
                client: "198.51.100.1",
                origin: None,
            })
            .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{bearer}");
        assert_eq!(headers[header::WWW_AUTHENTICATE], "Bearer");
    }
    assert_eq!(s.changes(&who, 0).await.0, StatusCode::OK);
}

#[tokio::test]
async fn lets_exactly_one_of_two_writers_on_one_rev_win() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let (_, first) = s
        .push(
            &who,
            json!([{ "name": name(1), "base": 0, "blob": blob("v1") }]),
        )
        .await;
    assert_eq!(
        first["accepted"],
        json!([{ "name": name(1), "rev": 1, "seq": 1 }])
    );

    // Two devices both start from rev 1.
    let (status, phone) = s
        .push(
            &who,
            json!([{ "name": name(1), "base": 1, "blob": blob("phone") }]),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    let (status, laptop) = s
        .push(
            &who,
            json!([
                { "name": name(1), "base": 1, "blob": blob("laptop") },
                { "name": name(2), "base": 0, "blob": blob("other") },
            ]),
        )
        .await;
    assert_eq!(status, StatusCode::OK);

    assert_eq!(
        phone["accepted"],
        json!([{ "name": name(1), "rev": 2, "seq": 2 }])
    );
    assert_eq!(phone["rejected"], json!([]));
    // The loser gets the winner's version back, and its other write still lands.
    assert_eq!(
        laptop["accepted"],
        json!([{ "name": name(2), "rev": 1, "seq": 3 }])
    );
    assert_eq!(
        laptop["rejected"],
        json!([{ "name": name(1), "rev": 2, "seq": 2, "blob": blob("phone") }])
    );

    // It merges, then wins on retry from the rev it was given.
    let (_, retry) = s
        .push(
            &who,
            json!([{ "name": name(1), "base": 2, "blob": blob("merged") }]),
        )
        .await;
    assert_eq!(
        retry["accepted"],
        json!([{ "name": name(1), "rev": 3, "seq": 4 }])
    );
    let records = s.pull(&who, 0).await;
    assert_eq!(
        records,
        vec![
            json!({ "name": name(2), "rev": 1, "seq": 3, "blob": blob("other") }),
            json!({ "name": name(1), "rev": 3, "seq": 4, "blob": blob("merged") }),
        ]
    );
}

#[tokio::test]
async fn answers_a_write_from_a_rev_the_server_never_had_with_no_record() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let (_, pushed) = s
        .push(
            &who,
            json!([{ "name": name(9), "base": 4, "blob": blob("x") }]),
        )
        .await;
    assert_eq!(
        pushed["rejected"],
        json!([{ "name": name(9), "rev": 0, "seq": 0, "blob": null }])
    );
}

#[tokio::test]
async fn meets_its_own_write_when_a_push_is_retried_after_it_landed() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let writes = json!([
        { "name": name(1), "base": 0, "blob": blob("game") },
        { "name": name(2), "base": 0, "blob": blob("puzzle") },
    ]);
    let (_, first) = s.push(&who, writes.clone()).await;
    assert_eq!(first["accepted"].as_array().unwrap().len(), 2);

    // The answer was lost; the device sends the same push again.
    let (status, again) = s.push(&who, writes).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(again["accepted"], json!([]));
    assert_eq!(
        again["rejected"],
        json!([
            { "name": name(1), "rev": 1, "seq": 1, "blob": blob("game") },
            { "name": name(2), "rev": 1, "seq": 2, "blob": blob("puzzle") },
        ])
    );
    let (_, page) = s.changes(&who, 0).await;
    assert_eq!(page["seq"], 2);
}

#[tokio::test]
async fn pages_changes_in_seq_order_across_page_boundaries() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let total = PAGE_RECORDS * 2 + 50;
    for batch in 0..total / 250 + 1 {
        let writes: Vec<Value> = (batch * 250..((batch + 1) * 250).min(total))
            .map(|i| {
                let mut n = [0u8; 16];
                n[..8].copy_from_slice(&(i as u64).to_be_bytes());
                json!({ "name": encode(&n), "base": 0, "blob": blob(&format!("record {i}")) })
            })
            .collect();
        assert_eq!(s.push(&who, json!(writes)).await.0, StatusCode::OK);
    }

    let (_, page) = s.changes(&who, 0).await;
    assert_eq!(page["records"].as_array().unwrap().len(), PAGE_RECORDS);
    assert_eq!(page["next"], PAGE_RECORDS);
    assert_eq!(page["seq"], total);
    assert!(decode::<16>(page["epoch"].as_str().unwrap()).is_some());

    let records = s.pull(&who, 0).await;
    let seqs: Vec<i64> = records.iter().map(|r| r["seq"].as_i64().unwrap()).collect();
    assert_eq!(seqs, (1..=total as i64).collect::<Vec<_>>());

    // A record written again moves to the end, and a device that has seen the rest gets only it.
    let first = records[0]["name"].clone();
    let (_, pushed) = s
        .push(
            &who,
            json!([{ "name": first, "base": 1, "blob": blob("again") }]),
        )
        .await;
    assert_eq!(pushed["accepted"][0]["seq"], total + 1);
    let records = s.pull(&who, total as i64).await;
    assert_eq!(
        records,
        vec![json!({ "name": first, "rev": 2, "seq": total + 1, "blob": blob("again") })]
    );
}

#[tokio::test]
async fn pages_by_bytes_as_well_as_records() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let big = "x".repeat(60 * 1024);
    for i in 0..20u8 {
        let write = json!([{ "name": name(i), "base": 0, "blob": blob(&big) }]);
        assert_eq!(s.push(&who, write).await.0, StatusCode::OK);
    }
    let (_, page) = s.changes(&who, 0).await;
    let n = page["records"].as_array().unwrap().len();
    assert_eq!(n, PAGE_BYTES.div_ceil(60 * 1024));
    assert_eq!(page["next"], n);
    assert_eq!(s.pull(&who, 0).await.len(), 20);
}

#[tokio::test]
async fn refuses_a_push_past_the_account_cap_with_413() {
    let s = server(
        Signup::Open,
        Limits {
            max_account_bytes: 1000,
            max_blob_bytes: 600,
            ..limits()
        },
    );
    let who = s.account().await;
    let (_, page) = s.changes(&who, 0).await;
    assert_eq!(
        (page["bytes"].clone(), page["maxBytes"].clone()),
        (json!(0), json!(1000))
    );

    let game = "g".repeat(600);
    let (status, _) = s
        .push(
            &who,
            json!([{ "name": name(1), "base": 0, "blob": blob(&game) }]),
        )
        .await;
    assert_eq!(status, StatusCode::OK);

    let (status, body) = s
        .push(
            &who,
            json!([
                { "name": name(2), "base": 0, "blob": blob("small") },
                { "name": name(3), "base": 0, "blob": blob(&game) },
            ]),
        )
        .await;
    assert_eq!(
        (status, body),
        (
            StatusCode::PAYLOAD_TOO_LARGE,
            json!({ "error": "account_full" })
        )
    );
    // Nothing of the refused push landed.
    let (_, page) = s.changes(&who, 0).await;
    assert_eq!(
        (page["seq"].clone(), page["bytes"].clone()),
        (json!(1), json!(600))
    );

    // A deletion that frees space goes through even beside a new record.
    let (status, body) = s
        .push(
            &who,
            json!([
                { "name": name(1), "base": 1, "blob": blob("deleted") },
                { "name": name(3), "base": 0, "blob": blob(&game) },
            ]),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (_, page) = s.changes(&who, 0).await;
    assert_eq!(page["bytes"], 607);

    let (status, body) = s
        .push(
            &who,
            json!([{ "name": name(4), "base": 0, "blob": blob(&"x".repeat(601)) }]),
        )
        .await;
    assert_eq!(
        (status, body),
        (
            StatusCode::PAYLOAD_TOO_LARGE,
            json!({ "error": "blob_too_large" })
        )
    );
}

#[tokio::test]
async fn lets_a_push_through_that_shrinks_an_account_already_over_its_cap() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let big = "b".repeat(2000);
    s.push(
        &who,
        json!([{ "name": name(1), "base": 0, "blob": blob(&big) }]),
    )
    .await;
    // The host lowers the cap below what the account holds.
    let tight = Sync::new(
        Config {
            signup: Signup::Open,
            limits: Limits {
                max_account_bytes: 1000,
                ..limits()
            },
            client_ip_header: None,
            held: held(&server_key()),
        },
        Store::open(&s.db).unwrap(),
        None,
    );
    let s = Server {
        app: router(Some(Arc::new(tight))),
        ..s
    };
    let (status, _) = s
        .push(
            &who,
            json!([{ "name": name(1), "base": 1, "blob": blob(&"b".repeat(1500)) }]),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = s
        .push(
            &who,
            json!([{ "name": name(1), "base": 2, "blob": blob(&"b".repeat(1600)) }]),
        )
        .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn refuses_a_body_past_the_request_cap_and_malformed_writes() {
    let s = server(
        Signup::Open,
        Limits {
            max_request_bytes: 4096,
            ..limits()
        },
    );
    let who = s.account().await;
    let (status, body) = s
        .push(
            &who,
            json!([{ "name": name(1), "base": 0, "blob": blob(&"x".repeat(4000)) }]),
        )
        .await;
    assert_eq!(
        (status, body),
        (
            StatusCode::PAYLOAD_TOO_LARGE,
            json!({ "error": "request_too_large" })
        )
    );
    for writes in [
        json!([{ "name": "short", "base": 0, "blob": blob("x") }]),
        json!([{ "name": name(1), "base": -1, "blob": blob("x") }]),
        json!([{ "name": name(1), "base": 0, "blob": "" }]),
        json!([{ "name": name(1), "base": 0, "blob": "a+b/" }]),
        json!([{ "name": name(1), "blob": blob("x") }]),
        json!("nope"),
    ] {
        let (status, body) = s.push(&who, writes.clone()).await;
        assert_eq!(
            (status, body),
            (StatusCode::BAD_REQUEST, json!({ "error": "bad_request" })),
            "{writes}"
        );
    }
    for query in ["", "?since=", "?since=-1", "?since=x", "?from=0"] {
        let path = format!("/sync/v1/changes{query}");
        let (status, _) = s.send(Method::GET, &path, Some(&who), None).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{query}");
    }
}

#[tokio::test]
async fn answers_429_past_the_request_rate_of_one_address() {
    let s = server(
        Signup::Open,
        Limits {
            requests_per_second: 1,
            request_burst: 3,
            ..limits()
        },
    );
    let mode = |client: &'static str| {
        s.call(Call {
            method: Method::GET,
            path: "/sync/v1",
            bearer: None,
            body: None,
            client,
            origin: None,
        })
    };
    for _ in 0..3 {
        assert_eq!(mode("198.51.100.9").await.0, StatusCode::OK);
    }
    let (status, body, headers) = mode("198.51.100.9").await;
    assert_eq!(
        (status, body),
        (
            StatusCode::TOO_MANY_REQUESTS,
            json!({ "error": "too_many_requests" })
        )
    );
    assert_eq!(headers[header::RETRY_AFTER], "1");
    assert_eq!(mode("198.51.100.10").await.0, StatusCode::OK);
}

#[tokio::test]
async fn stores_reads_and_deletes_a_wrapped_key_by_its_passkey_hash() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let other = s.account().await;
    let hash = encode(&[7; 32]);
    let path = format!("/sync/v1/passkeys/{hash}");
    let wrapped = encode(&[9; 60]);

    assert_eq!(
        s.send(Method::GET, &path, None, None).await.0,
        StatusCode::NOT_FOUND
    );
    let put = json!({ "wrapped": wrapped });
    let (status, _) = s.send(Method::PUT, &path, None, Some(put.clone())).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, body) = s
        .send(Method::PUT, &path, Some(&who), Some(put.clone()))
        .await;
    assert_eq!((status, body), (StatusCode::NO_CONTENT, Value::Null));

    // A device with no account yet reads it with no token.
    let (status, body) = s.send(Method::GET, &path, None, None).await;
    assert_eq!(
        (status, body),
        (StatusCode::OK, json!({ "wrapped": wrapped }))
    );

    let (status, body) = s.send(Method::PUT, &path, Some(&other), Some(put)).await;
    assert_eq!(
        (status, body),
        (StatusCode::CONFLICT, json!({ "error": "passkey_taken" }))
    );
    assert_eq!(
        s.send(Method::DELETE, &path, Some(&other), None).await.0,
        StatusCode::NOT_FOUND
    );

    let rewrapped = encode(&[8; 60]);
    let (status, _) = s
        .send(
            Method::PUT,
            &path,
            Some(&who),
            Some(json!({ "wrapped": rewrapped })),
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(
        s.send(Method::GET, &path, None, None).await.1,
        json!({ "wrapped": rewrapped })
    );

    assert_eq!(
        s.send(Method::DELETE, &path, Some(&who), None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        s.send(Method::GET, &path, None, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        s.send(Method::DELETE, &path, Some(&who), None).await.0,
        StatusCode::NOT_FOUND
    );

    let (status, _) = s
        .send(
            Method::PUT,
            &path,
            Some(&who),
            Some(json!({ "wrapped": encode(&[1; 257]) })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = s
        .send(Method::GET, "/sync/v1/passkeys/short", None, None)
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn deletes_an_account_with_its_records_and_passkeys() {
    let s = server(Signup::Open, limits());
    let who = s.account().await;
    let keep = s.account().await;
    for account in [&who, &keep] {
        s.push(
            account,
            json!([{ "name": name(1), "base": 0, "blob": blob("game") }]),
        )
        .await;
    }
    let path = format!("/sync/v1/passkeys/{}", encode(&[3; 32]));
    let put = json!({ "wrapped": encode(&[1; 60]) });
    s.send(Method::PUT, &path, Some(&who), Some(put)).await;
    let (_, before) = s.changes(&who, 0).await;

    let (status, _) = s
        .send(Method::DELETE, "/sync/v1/account", Some(&who), None)
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(s.changes(&who, 0).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(
        s.send(Method::GET, &path, None, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(s.pull(&keep, 0).await.len(), 1);

    // The same key creates the account again, empty and in a new epoch.
    let (status, created) = s.create(&who, None).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_ne!(created["epoch"], before["epoch"]);
    let (_, page) = s.changes(&who, 0).await;
    assert_eq!(
        (page["seq"].clone(), page["records"].clone()),
        (json!(0), json!([]))
    );
}
