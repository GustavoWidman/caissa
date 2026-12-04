//! Server-held passkeys: every way the server accepts one, and every way it refuses one.

use std::time::Duration;

use super::authenticator::{Authenticator, UP, UV};
use super::*;

/// An account made from a sync key, as the app makes one, so the server can check that the key
/// it keeps for a passkey derives the account.
struct Keyed {
    who: Account,
    key: [u8; 32],
}

impl Keyed {
    fn new() -> Keyed {
        let key = store::random::<32>();
        let mut auth = [0; 32];
        hkdf::Hkdf::<Sha256>::new(None, &key)
            .expand(b"caissa sync auth", &mut auth)
            .unwrap();
        let who = Account {
            id: crate::held::account_of(&key),
            auth: encode(&auth),
        };
        Keyed { who, key }
    }

    /// The user handle the app gives a passkey: the account id's bytes.
    fn user(&self) -> Vec<u8> {
        URL_SAFE_NO_PAD.decode(&self.who.id).unwrap()
    }

    fn key(&self) -> String {
        encode(&self.key)
    }
}

impl Server {
    async fn keyed(&self) -> Keyed {
        let keyed = Keyed::new();
        assert_eq!(self.create(&keyed.who, None).await.0, StatusCode::CREATED);
        keyed
    }

    /// A challenge from `path`, asked for from [`ORIGIN`].
    async fn challenge(&self, path: &str, who: Option<&Account>) -> String {
        let (status, body) = self.send(Method::POST, path, who, Some(json!({}))).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body["challenge"].as_str().unwrap().to_owned()
    }

    async fn registration(&self, keyed: &Keyed) -> String {
        self.challenge("/sync/v1/passkeys/registrations", Some(&keyed.who))
            .await
    }

    /// Asks for a challenge from `path` as `client`.
    async fn challenge_as(
        &self,
        path: &str,
        client: &str,
        who: Option<&Account>,
    ) -> (StatusCode, Value) {
        let (status, body, _) = self
            .call(Call {
                method: Method::POST,
                path,
                bearer: who.map(Account::bearer),
                body: Some(b"{}".to_vec()),
                client,
                origin: Some(ORIGIN),
            })
            .await;
        (status, body)
    }

    async fn sign_in(&self) -> String {
        self.challenge("/sync/v1/passkeys/sign-ins", None).await
    }

    async fn add_held(
        &self,
        keyed: &Keyed,
        challenge: &str,
        credential: Value,
    ) -> (StatusCode, Value) {
        let body = json!({ "challenge": challenge, "key": keyed.key(), "credential": credential });
        self.send(
            Method::POST,
            "/sync/v1/passkeys",
            Some(&keyed.who),
            Some(body),
        )
        .await
    }

    /// Adds `authenticator`'s passkey to the account, server-held.
    async fn add(&self, keyed: &Keyed, authenticator: &Authenticator) -> String {
        let challenge = self.registration(keyed).await;
        let (status, body) = self
            .add_held(keyed, &challenge, authenticator.create(&challenge))
            .await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
        body["hash"].as_str().unwrap().to_owned()
    }

    async fn assert(&self, challenge: &str, credential: Value) -> (StatusCode, Value) {
        let body = json!({ "challenge": challenge, "credential": credential });
        self.send(
            Method::POST,
            "/sync/v1/passkeys/assertions",
            None,
            Some(body),
        )
        .await
    }

    /// Signs in with `authenticator`'s passkey.
    async fn signed_in(&self, authenticator: &mut Authenticator) -> (StatusCode, Value) {
        let challenge = self.sign_in().await;
        self.assert(&challenge, authenticator.get(&challenge)).await
    }

    async fn passkeys(&self, who: &Account) -> Value {
        let (status, body) = self
            .send(Method::GET, "/sync/v1/passkeys", Some(who), None)
            .await;
        assert_eq!(status, StatusCode::OK);
        body["passkeys"].clone()
    }
}

fn refused() -> (StatusCode, Value) {
    (StatusCode::FORBIDDEN, json!({ "error": "passkey_refused" }))
}

#[tokio::test]
async fn keeps_the_sync_key_for_a_verified_es256_or_rs256_passkey_and_hands_it_back() {
    let s = server(Signup::Open, limits());
    for make in [Authenticator::es256, Authenticator::rs256] {
        let keyed = s.keyed().await;
        let mut authenticator = make(ORIGIN, &keyed.user());
        authenticator.counter = 1;
        let hash = s.add(&keyed, &authenticator).await;

        let (status, body) = s.signed_in(&mut authenticator).await;
        assert_eq!(
            (status, body),
            (StatusCode::OK, json!({ "key": keyed.key() }))
        );
        // The sign count it stored lets the next sign-in through, which counts on.
        assert_eq!(s.signed_in(&mut authenticator).await.0, StatusCode::OK);

        let listed = s.passkeys(&keyed.who).await;
        assert_eq!(listed[0]["hash"], hash);
        assert_eq!(listed[0]["held"], true);
        // Nothing for a device to unwrap: the key is the server's to hand out.
        let path = format!("/sync/v1/passkeys/{hash}");
        assert_eq!(
            s.send(Method::GET, &path, None, None).await.0,
            StatusCode::NOT_FOUND
        );
    }
}

#[tokio::test]
async fn lists_end_to_end_and_server_held_passkeys_apart() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    let e2e = encode(&[7; 32]);
    let path = format!("/sync/v1/passkeys/{e2e}");
    let put = json!({ "wrapped": encode(&[9; 60]) });
    s.send(Method::PUT, &path, Some(&keyed.who), Some(put))
        .await;
    let held = s
        .add(&keyed, &Authenticator::es256(ORIGIN, &keyed.user()))
        .await;

    let listed = s.passkeys(&keyed.who).await;
    let kinds: Vec<(Value, Value)> = (listed.as_array().unwrap().iter())
        .map(|p| (p["hash"].clone(), p["held"].clone()))
        .collect();
    assert_eq!(kinds.len(), 2);
    assert!(kinds.contains(&(json!(e2e), json!(false))));
    assert!(kinds.contains(&(json!(held), json!(true))));
    assert!(listed[0]["created"].as_i64().unwrap() > 0);
    let (status, _) = s.send(Method::GET, "/sync/v1/passkeys", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn refuses_a_passkey_made_for_another_origin_or_rp_id() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;

    let mut elsewhere = Authenticator::es256("https://evil.test", &keyed.user());
    let challenge = s.registration(&keyed).await;
    let credential = elsewhere.create(&challenge);
    assert_eq!(s.add_held(&keyed, &challenge, credential).await, refused());
    elsewhere.origin = ORIGIN.into();
    let challenge = s.registration(&keyed).await;
    let credential = elsewhere.create(&challenge);
    assert_eq!(s.add_held(&keyed, &challenge, credential).await, refused());

    // A passkey added rightly, then asserted from elsewhere.
    let mut authenticator = Authenticator::es256(ORIGIN, &keyed.user());
    s.add(&keyed, &authenticator).await;
    authenticator.origin = "https://evil.test".into();
    assert_eq!(s.signed_in(&mut authenticator).await, refused());
    authenticator.origin = ORIGIN.into();
    authenticator.rp_id = "evil.test".into();
    assert_eq!(s.signed_in(&mut authenticator).await, refused());

    // A page of another origin gets no challenge at all.
    for path in [
        "/sync/v1/passkeys/registrations",
        "/sync/v1/passkeys/sign-ins",
    ] {
        for origin in [Some("https://evil.test"), None] {
            let (status, body, _) = s
                .call(Call {
                    method: Method::POST,
                    path,
                    bearer: Some(keyed.who.bearer()),
                    body: Some(b"{}".to_vec()),
                    client: "198.51.100.1",
                    origin,
                })
                .await;
            assert_eq!(
                (status, body),
                (StatusCode::NOT_FOUND, json!({ "error": "not_found" }))
            );
        }
    }
}

#[tokio::test]
async fn takes_each_challenge_once() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    let mut authenticator = Authenticator::es256(ORIGIN, &keyed.user());
    let challenge = s.registration(&keyed).await;
    let credential = authenticator.create(&challenge);
    let added = s.add_held(&keyed, &challenge, credential.clone()).await;
    assert_eq!(added.0, StatusCode::CREATED);
    assert_eq!(s.add_held(&keyed, &challenge, credential).await, refused());

    let challenge = s.sign_in().await;
    let assertion = authenticator.get(&challenge);
    assert_eq!(
        s.assert(&challenge, assertion.clone()).await.0,
        StatusCode::OK
    );
    assert_eq!(s.assert(&challenge, assertion).await, refused());

    // A failed attempt spends its challenge too.
    let challenge = s.sign_in().await;
    let mut assertion = authenticator.get(&challenge);
    assertion["response"]["userHandle"] = json!(encode(&[0; 16]));
    assert_eq!(s.assert(&challenge, assertion).await, refused());
    let assertion = authenticator.get(&challenge);
    assert_eq!(s.assert(&challenge, assertion).await, refused());

    // A sign-in challenge is no registration challenge, and the other way round.
    let challenge = s.sign_in().await;
    let other = Authenticator::es256(ORIGIN, &keyed.user());
    let credential = other.create(&challenge);
    assert_eq!(s.add_held(&keyed, &challenge, credential).await, refused());
    let challenge = s.registration(&keyed).await;
    let assertion = authenticator.get(&challenge);
    assert_eq!(s.assert(&challenge, assertion).await, refused());
}

#[tokio::test(start_paused = true)]
async fn refuses_a_challenge_past_five_minutes() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    let mut authenticator = Authenticator::es256(ORIGIN, &keyed.user());

    let challenge = s.registration(&keyed).await;
    tokio::time::advance(Duration::from_secs(5 * 60)).await;
    let credential = authenticator.create(&challenge);
    assert_eq!(s.add_held(&keyed, &challenge, credential).await, refused());

    let challenge = s.registration(&keyed).await;
    tokio::time::advance(Duration::from_secs(4 * 60)).await;
    let credential = authenticator.create(&challenge);
    let added = s.add_held(&keyed, &challenge, credential).await;
    assert_eq!(added.0, StatusCode::CREATED);

    let challenge = s.sign_in().await;
    tokio::time::advance(Duration::from_secs(5 * 60)).await;
    let assertion = authenticator.get(&challenge);
    assert_eq!(s.assert(&challenge, assertion).await, refused());
}

#[tokio::test]
async fn refuses_a_bad_signature() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    for make in [Authenticator::es256, Authenticator::rs256] {
        let mut authenticator = make(ORIGIN, &keyed.user());
        s.add(&keyed, &authenticator).await;
        let challenge = s.sign_in().await;
        let mut assertion = authenticator.get(&challenge);
        let signature = assertion["response"]["signature"].as_str().unwrap();
        let mut bytes = URL_SAFE_NO_PAD.decode(signature).unwrap();
        let last = bytes.len() - 1;
        bytes[last] ^= 1;
        assertion["response"]["signature"] = json!(encode(&bytes));
        assert_eq!(s.assert(&challenge, assertion).await, refused());

        // Signed by another key under the same credential id.
        let mut impostor = Authenticator::es256(ORIGIN, &keyed.user());
        impostor.id = authenticator.id.clone();
        assert_eq!(s.signed_in(&mut impostor).await, refused());
    }
}

#[tokio::test]
async fn refuses_a_passkey_that_did_not_verify_the_user() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    let mut lax = Authenticator::es256(ORIGIN, &keyed.user());
    for flags in [UP, UV] {
        lax.flags = flags;
        let challenge = s.registration(&keyed).await;
        let credential = lax.create(&challenge);
        assert_eq!(s.add_held(&keyed, &challenge, credential).await, refused());
    }

    let mut authenticator = Authenticator::es256(ORIGIN, &keyed.user());
    s.add(&keyed, &authenticator).await;
    authenticator.flags = UP;
    assert_eq!(s.signed_in(&mut authenticator).await, refused());
}

#[tokio::test]
async fn refuses_a_sign_count_that_goes_back() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    let mut authenticator = Authenticator::es256(ORIGIN, &keyed.user());
    authenticator.counter = 10;
    s.add(&keyed, &authenticator).await;
    assert_eq!(s.signed_in(&mut authenticator).await.0, StatusCode::OK);

    // A copy of the key that counted less, or stopped counting.
    for counter in [5, 0] {
        authenticator.counter = counter;
        assert_eq!(s.signed_in(&mut authenticator).await, refused());
    }

    // A synced passkey that never counts signs in every time.
    let mut synced = Authenticator::es256(ORIGIN, &keyed.user());
    s.add(&keyed, &synced).await;
    for _ in 0..2 {
        assert_eq!(s.signed_in(&mut synced).await.0, StatusCode::OK);
    }
}

#[tokio::test]
async fn refuses_an_unknown_credential_or_another_account() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    let mut stranger = Authenticator::es256(ORIGIN, &keyed.user());
    assert_eq!(s.signed_in(&mut stranger).await, refused());

    // A registration challenge works for the account that asked for it, with that account's key.
    let other = s.keyed().await;
    let challenge = s.registration(&keyed).await;
    let credential = Authenticator::es256(ORIGIN, &other.user()).create(&challenge);
    assert_eq!(s.add_held(&other, &challenge, credential).await, refused());
    let challenge = s.registration(&keyed).await;
    let credential = Authenticator::es256(ORIGIN, &keyed.user()).create(&challenge);
    let body = json!({ "challenge": challenge, "key": other.key(), "credential": credential });
    let added = s
        .send(
            Method::POST,
            "/sync/v1/passkeys",
            Some(&keyed.who),
            Some(body),
        )
        .await;
    assert_eq!(added, refused());

    // A credential the server keeps, asserted with another account's user handle.
    let mut authenticator = Authenticator::es256(ORIGIN, &keyed.user());
    s.add(&keyed, &authenticator).await;
    authenticator.user = other.user();
    assert_eq!(s.signed_in(&mut authenticator).await, refused());

    let path = "/sync/v1/passkeys/registrations";
    let (status, _) = s.send(Method::POST, path, None, Some(json!({}))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let path = "/sync/v1/passkeys/assertions";
    let body = json!({ "challenge": "x" });
    let (status, _) = s.send(Method::POST, path, None, Some(body)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn answers_429_to_sign_ins_past_the_request_rate_of_one_address() {
    let s = server(
        Signup::Open,
        Limits {
            requests_per_second: 0,
            request_burst: 4,
            ..limits()
        },
    );
    let keyed = s.keyed().await;
    let mut authenticator = Authenticator::es256(ORIGIN, &keyed.user());
    // Creating the account, asking for a challenge and adding the passkey spend three requests.
    s.add(&keyed, &authenticator).await;
    let challenge = s.sign_in().await;
    let (status, body) = s.assert(&challenge, authenticator.get(&challenge)).await;
    assert_eq!(
        (status, body),
        (
            StatusCode::TOO_MANY_REQUESTS,
            json!({ "error": "too_many_requests" })
        )
    );
}

#[tokio::test]
async fn caps_the_challenges_one_address_holds_open() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    let (sign_ins, registrations) = (
        "/sync/v1/passkeys/sign-ins",
        "/sync/v1/passkeys/registrations",
    );
    let too_many = (
        StatusCode::TOO_MANY_REQUESTS,
        json!({ "error": "too_many_requests" }),
    );

    let mut open = Vec::new();
    loop {
        let (status, body) = s.challenge_as(sign_ins, "198.51.100.7", None).await;
        if status != StatusCode::OK {
            assert_eq!((status, body), too_many);
            break;
        }
        open.push(body["challenge"].as_str().unwrap().to_owned());
        assert!(open.len() < 1000, "one address holds 1,000 challenges open");
    }
    let asked = s
        .challenge_as(registrations, "198.51.100.7", Some(&keyed.who))
        .await;
    assert_eq!(asked, too_many);

    // Another address still gets its challenges.
    assert_eq!(
        s.challenge_as(sign_ins, "198.51.100.8", None).await.0,
        StatusCode::OK
    );
    let asked = s
        .challenge_as(registrations, "198.51.100.8", Some(&keyed.who))
        .await;
    assert_eq!(asked.0, StatusCode::OK);

    // A challenge spent, whatever came of it, frees its place.
    let mut stranger = Authenticator::es256(ORIGIN, &keyed.user());
    let assertion = stranger.get(&open[0]);
    assert_eq!(s.assert(&open[0], assertion).await, refused());
    assert_eq!(
        s.challenge_as(sign_ins, "198.51.100.7", None).await.0,
        StatusCode::OK
    );
}

#[tokio::test]
async fn forgets_a_server_held_key_with_its_passkey_or_its_account() {
    let s = server(Signup::Open, limits());
    let keyed = s.keyed().await;
    let mut deleted = Authenticator::es256(ORIGIN, &keyed.user());
    let hash = s.add(&keyed, &deleted).await;
    let mut kept = Authenticator::es256(ORIGIN, &keyed.user());
    s.add(&keyed, &kept).await;

    let path = format!("/sync/v1/passkeys/{hash}");
    let (status, _) = s.send(Method::DELETE, &path, Some(&keyed.who), None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(s.signed_in(&mut deleted).await, refused());
    assert_eq!(s.signed_in(&mut kept).await.0, StatusCode::OK);
    assert_eq!(s.passkeys(&keyed.who).await.as_array().unwrap().len(), 1);

    let (status, _) = s
        .send(Method::DELETE, "/sync/v1/account", Some(&keyed.who), None)
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(s.signed_in(&mut kept).await, refused());
    let sealed = Store::open(&s.db).unwrap().sealed_passkeys().unwrap();
    assert!(sealed.is_empty());
}

#[tokio::test]
async fn seals_every_held_key_again_under_a_new_first_server_key() {
    let s = server(Signup::Open, limits());
    let (old, new) = (server_key(), server_key());
    let db = s.db.clone();
    let at = |keys: &str| {
        let sync = Sync::new(
            Config {
                signup: Signup::Open,
                limits: limits(),
                client_ip_header: None,
                held: held(keys),
            },
            Store::open(&db).unwrap(),
            None,
        );
        router(Some(Arc::new(sync)))
    };
    let s = Server { app: at(&old), ..s };
    let keyed = s.keyed().await;
    let mut authenticator = Authenticator::es256(ORIGIN, &keyed.user());
    s.add(&keyed, &authenticator).await;
    let mut store = Store::open(&s.db).unwrap();
    // The database alone does not hold the sync key, in bytes or in base64url.
    let sealed = &store.sealed_passkeys().unwrap()[0].sealed;
    assert!(!sealed.windows(32).any(|w| w == keyed.key));
    assert!(!sealed.windows(43).any(|w| w == keyed.key().as_bytes()));

    let rotated = format!("{new}\n{old}\n");
    assert_eq!(held(&rotated).reseal(&mut store).unwrap(), (1, 0));
    assert_eq!(held(&rotated).reseal(&mut store).unwrap(), (0, 0));
    let s = Server { app: at(&new), ..s };
    let (status, body) = s.signed_in(&mut authenticator).await;
    assert_eq!(
        (status, body),
        (StatusCode::OK, json!({ "key": keyed.key() }))
    );

    // A key file that lost every key that sealed a passkey opens nothing.
    assert_eq!(held(&server_key()).reseal(&mut store).unwrap(), (0, 1));
    let s = Server { app: at(&old), ..s };
    assert_eq!(s.signed_in(&mut authenticator).await, refused());
}
