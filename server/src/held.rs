//! Server-held passkeys, for password managers without WebAuthn's `prf` extension. The server
//! verifies such a passkey with `webauthn-rs` and keeps the sync key for it, sealed under a
//! server key that lives outside the database. `docs/sync.md` lays out the trade under
//! "Server-held passkeys" and the key file under "The server key".

use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{self, Read as _, Write as _};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::time::{Duration, Instant};
use webauthn_rs::prelude::{
    DiscoverableAuthentication, Passkey, PasskeyRegistration, PublicKeyCredential,
    RegisterPublicKeyCredential, Url, Uuid, Webauthn, WebauthnBuilder,
};

use crate::store::{self, Hash, Kept, KeyId, SealedPasskey, Store};

/// How long a challenge stays good: the WebAuthn default timeout for one ceremony.
pub const CHALLENGE_TTL: Duration = Duration::from_secs(5 * 60);
/// The most challenges open at once, so that asking for them cannot fill the server's memory.
pub const MAX_OPEN: usize = 100_000;
/// The most challenges one client address holds open, so that filling [`MAX_OPEN`] takes
/// thousands of addresses. A ceremony takes one challenge, and a household behind one address
/// runs a few in 5 minutes.
pub const MAX_OPEN_PER_CLIENT: usize = 32;
const NONCE_BYTES: usize = 12;

/// A challenge the server issued, 32 random bytes from `webauthn-rs`.
pub type Challenge = Vec<u8>;

/// The site an origin names: `webauthn-rs` checks a ceremony against it, with the origin's host
/// as the RP ID, as a browser takes it when the page names none.
struct Party {
    origin: String,
    webauthn: Webauthn,
}

/// What a challenge was issued for.
enum Step {
    Register {
        account: String,
        state: PasskeyRegistration,
    },
    SignIn(DiscoverableAuthentication),
}

struct Open {
    party: usize,
    step: Step,
    /// The client address that asked for the challenge, as the rate limit counts it.
    client: String,
    expires: Instant,
}

/// The open challenges, and how many of them each client address holds.
#[derive(Default)]
struct Pending {
    open: HashMap<Challenge, Open>,
    by_client: HashMap<String, usize>,
}

impl Pending {
    fn insert(&mut self, challenge: Challenge, open: Open) {
        *self.by_client.entry(open.client.clone()).or_default() += 1;
        if let Some(replaced) = self.open.insert(challenge, open) {
            release(&mut self.by_client, &replaced.client);
        }
    }

    fn remove(&mut self, challenge: &[u8]) -> Option<Open> {
        let open = self.open.remove(challenge)?;
        release(&mut self.by_client, &open.client);
        Some(open)
    }

    /// Forgets every challenge past its time.
    fn expire(&mut self, now: Instant) {
        let by_client = &mut self.by_client;
        self.open.retain(|_, open| {
            let live = open.expires > now;
            if !live {
                release(by_client, &open.client);
            }
            live
        });
    }
}

/// Counts one challenge of `client` as no longer open.
fn release(by_client: &mut HashMap<String, usize>, client: &str) {
    if let Some(held) = by_client.get_mut(client) {
        *held -= 1;
        if *held == 0 {
            by_client.remove(client);
        }
    }
}

/// Why a ceremony could not start.
#[derive(Debug, PartialEq, Eq)]
pub enum Unstarted {
    /// The request's origin is none of the server's `--origin`s.
    Origin,
    /// [`MAX_OPEN`] challenges are open, or [`MAX_OPEN_PER_CLIENT`] of the client's.
    Full,
}

/// A ceremony that did not verify, for whatever reason, which the answer does not tell.
#[derive(Debug, PartialEq, Eq)]
pub struct Refused;

pub struct Held {
    parties: Vec<Party>,
    keys: ServerKeys,
    pending: Mutex<Pending>,
}

/// What a server-held passkey's row seals: the sync key and the credential, so that neither can
/// be swapped for another row's.
#[derive(Serialize, Deserialize)]
struct Sealed {
    key: [u8; 32],
    passkey: Passkey,
}

impl Held {
    /// Takes the server's `--origin`s. An origin that cannot be a WebAuthn site, such as `*` or
    /// an IP address, holds no passkeys.
    pub fn new(origins: &[String], keys: ServerKeys) -> Held {
        let parties = origins
            .iter()
            .filter(|origin| origin.as_str() != "*")
            .filter_map(|origin| {
                let party = Url::parse(origin).ok().and_then(|url| {
                    let rp_id = url.host_str()?.to_owned();
                    let webauthn = WebauthnBuilder::new(&rp_id, &url)
                        .ok()?
                        .rp_name("caissa")
                        .build()
                        .ok()?;
                    Some(Party {
                        origin: origin.clone(),
                        webauthn,
                    })
                });
                if party.is_none() {
                    eprintln!("caissa: {origin} is not a site a passkey can belong to");
                }
                party
            })
            .collect();
        Held {
            parties,
            keys,
            pending: Mutex::default(),
        }
    }

    fn pending(&self) -> MutexGuard<'_, Pending> {
        self.pending.lock().unwrap_or_else(|p| p.into_inner())
    }

    fn party(&self, origin: Option<&str>) -> Result<usize, Unstarted> {
        let origin = origin.ok_or(Unstarted::Origin)?;
        (self.parties.iter())
            .position(|party| party.origin == origin)
            .ok_or(Unstarted::Origin)
    }

    fn remember(&self, challenge: Challenge, open: Open, now: Instant) -> Result<(), Unstarted> {
        let mut pending = self.pending();
        if pending.open.len() >= MAX_OPEN {
            pending.expire(now);
        }
        let held = pending.by_client.get(&open.client).copied().unwrap_or(0);
        if pending.open.len() >= MAX_OPEN || held >= MAX_OPEN_PER_CLIENT {
            return Err(Unstarted::Full);
        }
        pending.insert(challenge, open);
        Ok(())
    }

    /// Takes the challenge's ceremony, so that a challenge works once whatever comes of it.
    fn take(&self, challenge: &[u8], now: Instant) -> Option<Open> {
        self.pending()
            .remove(challenge)
            .filter(|open| open.expires > now)
    }

    /// Forgets every challenge past its time.
    pub fn sweep(&self, now: Instant) {
        self.pending().expire(now);
    }

    /// A challenge for adding a passkey to `account`, from a page of `origin`, for `client`.
    pub fn start_registration(
        &self,
        origin: Option<&str>,
        account: &str,
        client: &str,
        now: Instant,
    ) -> Result<Challenge, Unstarted> {
        let party = self.party(origin)?;
        let user = account_uuid(account);
        let (options, state) = self.parties[party]
            .webauthn
            .start_passkey_registration(user, "caissa", "caissa", None)
            .expect("a registration starts for any user");
        let challenge = options.public_key.challenge.to_vec();
        let step = Step::Register {
            account: account.to_owned(),
            state,
        };
        self.remember(
            challenge.clone(),
            Open {
                party,
                step,
                client: client.to_owned(),
                expires: now + CHALLENGE_TTL,
            },
            now,
        )?;
        Ok(challenge)
    }

    /// A challenge for signing in with a passkey, from a page of `origin`, for `client`.
    pub fn start_sign_in(
        &self,
        origin: Option<&str>,
        client: &str,
        now: Instant,
    ) -> Result<Challenge, Unstarted> {
        let party = self.party(origin)?;
        let (options, state) = self.parties[party]
            .webauthn
            .start_discoverable_authentication()
            .expect("a sign-in starts with no credentials");
        let challenge = options.public_key.challenge.to_vec();
        self.remember(
            challenge.clone(),
            Open {
                party,
                step: Step::SignIn(state),
                client: client.to_owned(),
                expires: now + CHALLENGE_TTL,
            },
            now,
        )?;
        Ok(challenge)
    }

    /// Verifies a new passkey of `account` against the challenge it answers, and seals the sync
    /// key with it. The key must derive the account, so a key the server hands out later always
    /// opens the account it was filed under.
    pub fn register(
        &self,
        challenge: &[u8],
        account: &str,
        key: &[u8; 32],
        credential: &RegisterPublicKeyCredential,
        now: Instant,
    ) -> Result<(Hash, Kept), Refused> {
        let open = self.take(challenge, now).ok_or(Refused)?;
        let Step::Register {
            account: owner,
            state,
        } = open.step
        else {
            return Err(Refused);
        };
        if owner != account || account_of(key) != account {
            return Err(Refused);
        }
        let passkey = self.parties[open.party]
            .webauthn
            .finish_passkey_registration(credential, &state)
            .map_err(|error| {
                eprintln!("caissa: a passkey did not verify: {error}");
                Refused
            })?;
        let hash: Hash = Sha256::digest(passkey.cred_id().as_slice()).into();
        let (key_id, sealed) = self.keys.seal(&hash, account, key, passkey);
        Ok((hash, Kept::Sealed { key_id, sealed }))
    }

    /// Verifies an assertion against the challenge it answers and the passkey the store keeps
    /// for its credential, and answers the sync key. The store keeps the new sign count.
    pub fn sign_in(
        &self,
        store: &mut Store,
        challenge: &[u8],
        credential: &PublicKeyCredential,
        now: Instant,
    ) -> store::Result<Result<[u8; 32], Refused>> {
        let Some(Open {
            party,
            step: Step::SignIn(state),
            ..
        }) = self.take(challenge, now)
        else {
            return Ok(Err(Refused));
        };
        let webauthn = &self.parties[party].webauthn;
        let Ok((user, credential_id)) = webauthn.identify_discoverable_authentication(credential)
        else {
            return Ok(Err(Refused));
        };
        let hash: Hash = Sha256::digest(credential_id).into();
        let Some(row) = store.sealed_passkey(&hash)? else {
            return Ok(Err(Refused));
        };
        let Some(Sealed { key, mut passkey }) = self.keys.open(&row) else {
            return Ok(Err(Refused));
        };
        let account = row.account;
        if account_uuid(&account) != user {
            return Ok(Err(Refused));
        }
        let Ok(result) =
            webauthn.finish_discoverable_authentication_v2(credential, state, &passkey)
        else {
            return Ok(Err(Refused));
        };
        if passkey.update_credential(&result) == Some(true) {
            let (key_id, sealed) = self.keys.seal(&hash, &account, &key, passkey);
            store.reseal_passkey(&hash, &key_id, &sealed)?;
        }
        Ok(Ok(key))
    }

    /// Seals every server-held passkey again under the first server key. Returns how many it
    /// sealed again, and how many no server key opens.
    pub fn reseal(&self, store: &mut Store) -> store::Result<(usize, usize)> {
        let current = self.keys.current();
        let (mut resealed, mut lost) = (0, 0);
        for row in store.sealed_passkeys()? {
            if row.key_id == current {
                continue;
            }
            let Some(Sealed { key, passkey }) = self.keys.open(&row) else {
                lost += 1;
                continue;
            };
            let (key_id, sealed) = self.keys.seal(&row.hash, &row.account, &key, passkey);
            store.reseal_passkey(&row.hash, &key_id, &sealed)?;
            resealed += 1;
        }
        Ok((resealed, lost))
    }
}

/// The account id a sync key derives: HKDF-SHA-256 with the info `caissa sync id`, as the app
/// derives it.
pub fn account_of(key: &[u8; 32]) -> String {
    let mut id = [0; 16];
    Hkdf::<Sha256>::new(None, key)
        .expand(b"caissa sync id", &mut id)
        .expect("16 bytes is a valid HKDF output");
    URL_SAFE_NO_PAD.encode(id)
}

/// The account id as the WebAuthn user handle the app gives a passkey: its 16 bytes.
fn account_uuid(account: &str) -> Uuid {
    Uuid::from_bytes(decode(account).unwrap_or_default())
}

fn decode<const N: usize>(text: &str) -> Option<[u8; N]> {
    URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()
}

/// Whether a key file with permission bits `mode` keeps the keys to its owner. Others may never
/// open it. In systemd's credentials directory, which only the service's user can enter, the
/// group bits systemd's access control shows on a credential are allowed.
fn private_enough(mode: u32, credential: bool) -> bool {
    let open = if credential { 0o007 } else { 0o077 };
    mode & open == 0
}

/// Whether `path` lies in the credentials directory systemd hands this service.
fn is_credential(path: &Path) -> bool {
    std::env::var_os("CREDENTIALS_DIRECTORY").is_some_and(|dir| path.starts_with(dir))
}

/// The keys that seal server-held passkeys. The first seals; every one opens.
pub struct ServerKeys {
    keys: Vec<(KeyId, Aes256Gcm)>,
}

impl ServerKeys {
    /// Reads the key file, or creates it with one new key, readable by this user only, when
    /// there is none. Refuses a file others may open, or one its group may open outside the
    /// credentials directory systemd hands the service.
    pub fn load(path: &Path) -> Result<ServerKeys, String> {
        let shown = path.display();
        match File::open(path) {
            Ok(mut file) => {
                let mut text = String::new();
                let mode = file
                    .metadata()
                    .and_then(|meta| file.read_to_string(&mut text).map(|_| meta))
                    .map_err(|e| format!("{shown}: {e}"))?
                    .permissions()
                    .mode();
                if !private_enough(mode, is_credential(path)) {
                    return Err(format!(
                        "{shown} is open to group or others, mode {:o}; make it its owner's alone \
                         with chmod 600 {shown}",
                        mode & 0o777
                    ));
                }
                ServerKeys::parse(&text).map_err(|e| format!("{shown}: {e}"))
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let line = format!("{}\n", URL_SAFE_NO_PAD.encode(store::random::<32>()));
                let created = OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .mode(0o600)
                    .open(path)
                    .and_then(|mut file| {
                        file.write_all(line.as_bytes())?;
                        file.sync_all()
                    });
                match created {
                    Ok(()) => ServerKeys::parse(&line).map_err(|e| format!("{shown}: {e}")),
                    // Another process created it first.
                    Err(e) if e.kind() == io::ErrorKind::AlreadyExists => ServerKeys::load(path),
                    Err(e) => Err(format!("{shown}: {e}")),
                }
            }
            Err(e) => Err(format!("{shown}: {e}")),
        }
    }

    /// One key per line, 32 bytes in unpadded base64url; blank lines are skipped.
    pub fn parse(text: &str) -> Result<ServerKeys, String> {
        let keys = text
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(|line| {
                let key: [u8; 32] =
                    decode(line).ok_or("each line must be 32 bytes of unpadded base64url")?;
                let id: [u8; 32] = Sha256::digest(key).into();
                let id: KeyId = id[..8].try_into().expect("8 of 32 bytes");
                Ok((id, Aes256Gcm::new(&key.into())))
            })
            .collect::<Result<Vec<_>, &str>>()?;
        if keys.is_empty() {
            return Err("holds no key".into());
        }
        Ok(ServerKeys { keys })
    }

    fn current(&self) -> KeyId {
        self.keys[0].0
    }

    /// `nonce ‖ AES-256-GCM(first key, {sync key, passkey})`, bound to the row by its hash and
    /// account, with the id of the key that sealed it.
    fn seal(
        &self,
        hash: &Hash,
        account: &str,
        key: &[u8; 32],
        passkey: Passkey,
    ) -> (KeyId, Vec<u8>) {
        let (key_id, cipher) = &self.keys[0];
        let plain =
            serde_json::to_vec(&Sealed { key: *key, passkey }).expect("a passkey serializes");
        let nonce: [u8; NONCE_BYTES] = store::random();
        let aad = [&hash[..], account.as_bytes()].concat();
        let sealed = cipher
            .encrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: &plain,
                    aad: &aad,
                },
            )
            .expect("AES-GCM seals a short message");
        (*key_id, [&nonce[..], &sealed].concat())
    }

    fn open(&self, row: &SealedPasskey) -> Option<Sealed> {
        let (_, cipher) = self.keys.iter().find(|(id, _)| *id == row.key_id)?;
        let (nonce, body) = row.sealed.split_at_checked(NONCE_BYTES)?;
        let nonce: [u8; NONCE_BYTES] = nonce.try_into().ok()?;
        let aad = [&row.hash[..], row.account.as_bytes()].concat();
        let plain = cipher
            .decrypt(
                &Nonce::from(nonce),
                Payload {
                    msg: body,
                    aad: &aad,
                },
            )
            .ok()?;
        serde_json::from_slice(&plain).ok()
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    #[test]
    fn creates_a_key_file_only_its_user_reads_and_reads_it_back() {
        let dir = std::env::temp_dir().join(format!(
            "caissa-keys-{}",
            URL_SAFE_NO_PAD.encode(store::random::<8>())
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("passkey-keys");
        let created = ServerKeys::load(&path).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        assert_eq!(
            ServerKeys::load(&path).unwrap().current(),
            created.current()
        );

        std::fs::write(&path, "not a key\n").unwrap();
        assert!(ServerKeys::load(&path).is_err());
        std::fs::write(&path, "\n").unwrap();
        assert!(ServerKeys::load(&path).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn refuses_a_key_file_open_to_group_or_others() {
        let dir = std::env::temp_dir().join(format!(
            "caissa-keys-{}",
            URL_SAFE_NO_PAD.encode(store::random::<8>())
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("passkey-keys");
        let line = format!("{}\n", URL_SAFE_NO_PAD.encode(store::random::<32>()));
        std::fs::write(&path, &line).unwrap();
        for mode in [0o640, 0o604, 0o620, 0o644] {
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
            let error = ServerKeys::load(&path).err().unwrap_or_default();
            assert!(error.contains("chmod 600"), "{mode:o}: {error}");
        }
        for mode in [0o600, 0o400] {
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
            assert!(ServerKeys::load(&path).is_ok(), "{mode:o}");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn takes_a_systemd_credential_its_group_may_read_but_never_others() {
        // systemd shows a credential handed to the service's user as mode 440.
        for mode in [0o440, 0o400, 0o600, 0o640] {
            assert!(private_enough(mode, true), "{mode:o}");
        }
        for mode in [0o444, 0o604, 0o644] {
            assert!(!private_enough(mode, true), "{mode:o}");
        }
        assert!(!private_enough(0o440, false));
    }

    #[test]
    fn derives_the_account_id_as_the_app_does() {
        // What the app's deriveKeys gives for a key of 32 zero bytes.
        assert_eq!(account_of(&[0; 32]), "j1pAMjaOB9aFTJb88W8rzw");
    }
}
