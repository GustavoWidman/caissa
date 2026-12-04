//! The sync store: accounts, their records, passkeys and invites, in one SQLite database. The
//! devices encrypt every record and every end-to-end passkey's wrapped key, and the server seals
//! a server-held passkey's sync key under a key the database does not hold, so the store holds
//! only opaque blobs and the counters that order them.
//!
//! Each account has a counter, `seq`, that every accepted write increments and stamps on the
//! record it writes, so the records written after a given `seq` are what a device has not seen.
//! Each record has its own `rev`, which a write sets to the `rev` it started from plus one. Each
//! account also has an `epoch`, a random id that changes when the store's copy of the account
//! starts over, as after [`restore`].

use std::fs::{File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OpenFlags, OptionalExtension, TransactionBehavior, params};

/// A record's server name: the first 16 bytes of an HMAC the device computes.
pub type Name = [u8; 16];
/// A random id that names one life of an account's records.
pub type Epoch = [u8; 16];
/// A SHA-256 digest: of an auth token, an invite code or a passkey's credential id.
pub type Hash = [u8; 32];
/// Names the server key that sealed a server-held passkey: the first 8 bytes of its SHA-256.
pub type KeyId = [u8; 8];

/// Each step takes the schema from the version before it to its own, which is its index plus
/// one. A step is never edited once released: a change to the schema is a new step.
const MIGRATIONS: &[&str] = &[
    r#"
    CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        auth_hash BLOB NOT NULL,
        epoch BLOB NOT NULL,
        seq INTEGER NOT NULL,
        bytes INTEGER NOT NULL,
        created_at INTEGER NOT NULL
    );
    CREATE TABLE records (
        account TEXT NOT NULL,
        name BLOB NOT NULL,
        rev INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        blob BLOB NOT NULL,
        PRIMARY KEY (account, name)
    );
    CREATE UNIQUE INDEX records_by_seq ON records (account, seq);
    CREATE TABLE passkeys (
        hash BLOB PRIMARY KEY,
        account TEXT NOT NULL,
        wrapped BLOB NOT NULL,
        created_at INTEGER NOT NULL
    );
    CREATE INDEX passkeys_by_account ON passkeys (account);
    CREATE TABLE invites (
        hash BLOB PRIMARY KEY,
        uses_left INTEGER NOT NULL,
        expires_at INTEGER,
        created_at INTEGER NOT NULL
    );
"#,
    r#"
    CREATE TABLE passkeys_held (
        hash BLOB PRIMARY KEY,
        account TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        wrapped BLOB,
        sealed BLOB,
        key_id BLOB,
        CHECK ((wrapped IS NULL) <> (sealed IS NULL) AND (sealed IS NULL) = (key_id IS NULL))
    );
    INSERT INTO passkeys_held (hash, account, created_at, wrapped)
        SELECT hash, account, created_at, wrapped FROM passkeys;
    DROP TABLE passkeys;
    ALTER TABLE passkeys_held RENAME TO passkeys;
    CREATE INDEX passkeys_by_account ON passkeys (account);
"#,
];

#[derive(Debug)]
pub enum Error {
    Sql(rusqlite::Error),
    Io(io::Error),
    /// Another process holds the database's lock: a running `caissa serve` or `caissa restore`.
    Busy(PathBuf),
    /// The database's schema is newer than this binary knows.
    Newer {
        found: usize,
        known: usize,
    },
    /// The file is a SQLite database but not one that caissa wrote.
    Foreign(PathBuf),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Sql(e) => write!(f, "database: {e}"),
            Error::Io(e) => write!(f, "{e}"),
            Error::Busy(lock) => write!(
                f,
                "{} is held by a running caissa serve or caissa restore",
                lock.display()
            ),
            Error::Newer { found, known } => write!(
                f,
                "the database is at schema version {found}, and this caissa knows up to {known}"
            ),
            Error::Foreign(path) => write!(f, "{} is not a caissa database", path.display()),
        }
    }
}

impl std::error::Error for Error {}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Error::Sql(e)
    }
}

impl From<io::Error> for Error {
    fn from(e: io::Error) -> Self {
        Error::Io(e)
    }
}

pub type Result<T> = std::result::Result<T, Error>;

/// The seconds since the Unix epoch.
pub fn now() -> i64 {
    let since = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or(Duration::ZERO);
    since.as_secs() as i64
}

/// Bytes from the operating system's random source.
pub fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).expect("the operating system's random source");
    bytes
}

/// The lock file beside a database. `caissa serve` holds it while it runs, and `caissa restore`
/// while it replaces the database, so neither runs while the other does. SQLite's own locks
/// cannot tell this: a server between requests holds none.
pub fn lock_path(db: &Path) -> PathBuf {
    let mut path = db.as_os_str().to_owned();
    path.push(".lock");
    path.into()
}

/// Takes the database's lock, or fails with [`Error::Busy`] while another process holds it.
/// The lock lasts as long as the returned file stays open, and the kernel lets it go when the
/// process ends however it ends, so a crash never leaves it behind.
pub fn lock(db: &Path) -> Result<File> {
    let path = lock_path(db);
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(&path)?;
    match file.try_lock() {
        Ok(()) => Ok(file),
        Err(std::fs::TryLockError::WouldBlock) => Err(Error::Busy(path)),
        Err(std::fs::TryLockError::Error(e)) => Err(e.into()),
    }
}

/// A stored record, or the absence of one: `rev` 0 with no blob.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Record {
    pub name: Name,
    pub rev: i64,
    pub seq: i64,
    pub blob: Option<Vec<u8>>,
}

/// A write a device pushes: the record's new blob and the `rev` it started from, 0 for a record
/// the account does not hold yet.
#[derive(Debug, Clone)]
pub struct Write {
    pub name: Name,
    pub base: i64,
    pub blob: Vec<u8>,
}

/// A write the store applied, with the `rev` and `seq` it gave the record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Accepted {
    pub name: Name,
    pub rev: i64,
    pub seq: i64,
}

#[derive(Debug)]
pub struct Pushed {
    pub epoch: Epoch,
    pub accepted: Vec<Accepted>,
    /// The store's current version of each record a write lost the compare-and-set on.
    pub rejected: Vec<Record>,
}

/// A push refused as a whole, because it would leave the account over its byte cap and larger
/// than before.
#[derive(Debug, PartialEq, Eq)]
pub struct OverQuota;

#[derive(Debug)]
pub struct Page {
    pub epoch: Epoch,
    /// The account's latest `seq`.
    pub seq: i64,
    /// The `seq` to ask from next: the last record's when the page is full, else `seq`.
    pub next: i64,
    /// The bytes the account's blobs take.
    pub bytes: i64,
    pub records: Vec<Record>,
}

/// How [`Store::create_account`] went.
#[derive(Debug, PartialEq, Eq)]
pub enum Created {
    New(Epoch),
    /// The account already exists with the same auth token, as when a device retries a create
    /// whose answer it lost. Nothing changed, and no invite was spent.
    Existing(Epoch),
    /// The account exists with another auth token.
    Taken,
    /// The invite is unknown, used up or expired.
    BadInvite,
}

/// What the store keeps for a passkey.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kept {
    /// An end-to-end passkey: the sync key wrapped under its PRF output, which only the
    /// authenticator computes.
    Wrapped(Vec<u8>),
    /// A server-held passkey: its credential and the sync key, sealed under the server key
    /// `key_id` names.
    Sealed { key_id: KeyId, sealed: Vec<u8> },
}

/// A server-held passkey's row.
#[derive(Debug, PartialEq, Eq)]
pub struct SealedPasskey {
    pub hash: Hash,
    pub account: String,
    pub key_id: KeyId,
    pub sealed: Vec<u8>,
}

impl SealedPasskey {
    fn of(row: &rusqlite::Row) -> rusqlite::Result<SealedPasskey> {
        Ok(SealedPasskey {
            hash: row.get(0)?,
            account: row.get(1)?,
            key_id: row.get(2)?,
            sealed: row.get(3)?,
        })
    }
}

/// A passkey as the account's list shows it.
#[derive(Debug, PartialEq, Eq)]
pub struct Listed {
    pub hash: Hash,
    pub held: bool,
    pub created_at: i64,
}

#[derive(Debug, PartialEq, Eq)]
pub enum PasskeyPut {
    Stored,
    /// Another account stores a key under this hash.
    Taken,
    /// The account holds as many passkeys as it may.
    Full,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Invite {
    pub hash: Hash,
    pub uses_left: i64,
    pub expires_at: Option<i64>,
    pub created_at: i64,
}

pub struct Store {
    conn: Connection,
}

impl Store {
    /// Opens or creates the database at `path` and brings its schema up to date.
    pub fn open(path: &Path) -> Result<Store> {
        let conn = Connection::open(path)?;
        // WAL lets the admin commands read and write beside a running server. FULL syncs each
        // commit before the answer goes out: a device that saw a write accepted saves the
        // write's `seq`, and a store that lost the write would later give that `seq` to another
        // record the device then skips.
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "FULL")?;
        conn.busy_timeout(Duration::from_secs(5))?;
        let mut store = Store { conn };
        store.migrate(false)?;
        Ok(store)
    }

    /// Applies every migration the database lacks. With `existing`, the database must already
    /// be caissa's.
    fn migrate(&mut self, existing: bool) -> Result<()> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let has_table: bool = tx.query_row(
            "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'migrations')",
            [],
            |row| row.get(0),
        )?;
        if !has_table {
            let empty: bool = tx.query_row(
                "SELECT NOT EXISTS (SELECT 1 FROM sqlite_master)",
                [],
                |row| row.get(0),
            )?;
            if existing || !empty {
                return Err(Error::Foreign(
                    tx.path().map(PathBuf::from).unwrap_or_default(),
                ));
            }
            tx.execute_batch(
                "CREATE TABLE migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)",
            )?;
        }
        let found: i64 = tx.query_row(
            "SELECT coalesce(max(version), 0) FROM migrations",
            [],
            |row| row.get(0),
        )?;
        let found = found as usize;
        if found > MIGRATIONS.len() {
            return Err(Error::Newer {
                found,
                known: MIGRATIONS.len(),
            });
        }
        for (step, sql) in MIGRATIONS.iter().enumerate().skip(found) {
            tx.execute_batch(sql)?;
            tx.execute(
                "INSERT INTO migrations (version, applied_at) VALUES (?1, ?2)",
                params![step as i64 + 1, now()],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Creates an account, spending one use of `invite` when one is given.
    pub fn create_account(
        &mut self,
        id: &str,
        auth_hash: &Hash,
        invite: Option<&Hash>,
        now: i64,
    ) -> Result<Created> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing: Option<(Hash, Epoch)> = tx
            .query_row(
                "SELECT auth_hash, epoch FROM accounts WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        if let Some((stored, epoch)) = existing {
            return Ok(if same(&stored, auth_hash) {
                Created::Existing(epoch)
            } else {
                Created::Taken
            });
        }
        if let Some(invite) = invite {
            let spent = tx.execute(
                "UPDATE invites SET uses_left = uses_left - 1
                 WHERE hash = ?1 AND uses_left > 0 AND (expires_at IS NULL OR expires_at > ?2)",
                params![invite, now],
            )?;
            if spent == 0 {
                return Ok(Created::BadInvite);
            }
        }
        let epoch: Epoch = random();
        tx.execute(
            "INSERT INTO accounts (id, auth_hash, epoch, seq, bytes, created_at)
             VALUES (?1, ?2, ?3, 0, 0, ?4)",
            params![id, auth_hash, epoch, now],
        )?;
        tx.commit()?;
        Ok(Created::New(epoch))
    }

    /// Whether `auth_hash` is the account's. An unknown account is not.
    pub fn authenticate(&self, id: &str, auth_hash: &Hash) -> Result<bool> {
        let stored: Option<Hash> = self
            .conn
            .prepare_cached("SELECT auth_hash FROM accounts WHERE id = ?1")?
            .query_row([id], |row| row.get(0))
            .optional()?;
        Ok(stored.is_some_and(|stored| same(&stored, auth_hash)))
    }

    /// The account's records written after `since`, oldest first: at most `max_records`, and no
    /// more once their blobs pass `max_bytes`, though always at least one.
    pub fn changes(
        &mut self,
        account: &str,
        since: i64,
        max_records: usize,
        max_bytes: usize,
    ) -> Result<Page> {
        // One read transaction, so the account's `seq` and the records agree.
        let tx = self.conn.transaction()?;
        let (epoch, seq, bytes) = tx
            .prepare_cached("SELECT epoch, seq, bytes FROM accounts WHERE id = ?1")?
            .query_row([account], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        let mut records = Vec::new();
        let mut size = 0;
        let mut full = false;
        {
            let mut select = tx.prepare_cached(
                "SELECT name, rev, seq, blob FROM records
                 WHERE account = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3",
            )?;
            let mut rows = select.query(params![account, since, max_records as i64])?;
            while let Some(row) = rows.next()? {
                let blob: Vec<u8> = row.get(3)?;
                size += blob.len();
                records.push(Record {
                    name: row.get(0)?,
                    rev: row.get(1)?,
                    seq: row.get(2)?,
                    blob: Some(blob),
                });
                if records.len() == max_records || size >= max_bytes {
                    full = true;
                    break;
                }
            }
        }
        let next = match records.last() {
            Some(last) if full => last.seq,
            _ => seq,
        };
        Ok(Page {
            epoch,
            seq,
            next,
            bytes,
            records,
        })
    }

    /// Applies each write whose `base` still equals its record's `rev`, all in one transaction.
    /// Refused as a whole when it would leave the account over `max_bytes` and larger than
    /// before, so a push that frees space always goes through.
    pub fn push(
        &mut self,
        account: &str,
        writes: &[Write],
        max_bytes: i64,
    ) -> Result<std::result::Result<Pushed, OverQuota>> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let (epoch, mut seq, before): (Epoch, i64, i64) = tx
            .prepare_cached("SELECT epoch, seq, bytes FROM accounts WHERE id = ?1")?
            .query_row([account], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
        let mut bytes = before;
        let mut accepted = Vec::new();
        let mut lost = Vec::new();
        {
            let mut current = tx.prepare_cached(
                "SELECT rev, length(blob) FROM records WHERE account = ?1 AND name = ?2",
            )?;
            let mut upsert = tx.prepare_cached(
                "INSERT INTO records (account, name, rev, seq, blob) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (account, name)
                 DO UPDATE SET rev = excluded.rev, seq = excluded.seq, blob = excluded.blob",
            )?;
            for write in writes {
                let (rev, size): (i64, i64) = current
                    .query_row(params![account, write.name], |row| {
                        Ok((row.get(0)?, row.get(1)?))
                    })
                    .optional()?
                    .unwrap_or((0, 0));
                if rev != write.base {
                    lost.push(write.name);
                    continue;
                }
                seq += 1;
                let rev = write.base + 1;
                upsert.execute(params![account, write.name, rev, seq, write.blob])?;
                bytes += write.blob.len() as i64 - size;
                accepted.push(Accepted {
                    name: write.name,
                    rev,
                    seq,
                });
            }
        }
        if bytes > max_bytes && bytes > before {
            return Ok(Err(OverQuota));
        }
        // Read after every write, so a name pushed twice comes back as the push left it.
        let mut rejected = Vec::with_capacity(lost.len());
        {
            let mut read = tx.prepare_cached(
                "SELECT rev, seq, blob FROM records WHERE account = ?1 AND name = ?2",
            )?;
            for name in lost {
                let record = read
                    .query_row(params![account, name], |row| {
                        Ok(Record {
                            name,
                            rev: row.get(0)?,
                            seq: row.get(1)?,
                            blob: Some(row.get(2)?),
                        })
                    })
                    .optional()?
                    .unwrap_or(Record {
                        name,
                        rev: 0,
                        seq: 0,
                        blob: None,
                    });
                rejected.push(record);
            }
        }
        tx.execute(
            "UPDATE accounts SET seq = ?2, bytes = ?3 WHERE id = ?1",
            params![account, seq, bytes],
        )?;
        tx.commit()?;
        Ok(Ok(Pushed {
            epoch,
            accepted,
            rejected,
        }))
    }

    /// Stores a passkey under the hash of its credential id, replacing the account's own
    /// passkey there.
    pub fn put_passkey(
        &mut self,
        account: &str,
        hash: &Hash,
        kept: &Kept,
        max_per_account: usize,
        now: i64,
    ) -> Result<PasskeyPut> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let owner: Option<String> = tx
            .query_row(
                "SELECT account FROM passkeys WHERE hash = ?1",
                [hash],
                |row| row.get(0),
            )
            .optional()?;
        match owner {
            Some(owner) if owner != account => return Ok(PasskeyPut::Taken),
            Some(_) => {}
            None => {
                let held: i64 = tx.query_row(
                    "SELECT count(*) FROM passkeys WHERE account = ?1",
                    [account],
                    |row| row.get(0),
                )?;
                if held as usize >= max_per_account {
                    return Ok(PasskeyPut::Full);
                }
            }
        }
        let (wrapped, sealed, key_id) = match kept {
            Kept::Wrapped(wrapped) => (Some(wrapped), None, None),
            Kept::Sealed { key_id, sealed } => (None, Some(sealed), Some(key_id)),
        };
        tx.execute(
            "INSERT INTO passkeys (hash, account, created_at, wrapped, sealed, key_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT (hash) DO UPDATE SET
                wrapped = excluded.wrapped, sealed = excluded.sealed, key_id = excluded.key_id",
            params![hash, account, now, wrapped, sealed, key_id],
        )?;
        tx.commit()?;
        Ok(PasskeyPut::Stored)
    }

    /// The wrapped key of the end-to-end passkey under `hash`.
    pub fn passkey(&self, hash: &Hash) -> Result<Option<Vec<u8>>> {
        Ok(self
            .conn
            .query_row(
                "SELECT wrapped FROM passkeys WHERE hash = ?1 AND wrapped IS NOT NULL",
                [hash],
                |row| row.get(0),
            )
            .optional()?)
    }

    /// The server-held passkey under `hash`.
    pub fn sealed_passkey(&self, hash: &Hash) -> Result<Option<SealedPasskey>> {
        Ok(self
            .conn
            .query_row(
                "SELECT hash, account, key_id, sealed FROM passkeys
                 WHERE hash = ?1 AND sealed IS NOT NULL",
                [hash],
                SealedPasskey::of,
            )
            .optional()?)
    }

    /// Every server-held passkey.
    pub fn sealed_passkeys(&self) -> Result<Vec<SealedPasskey>> {
        let mut select = self.conn.prepare(
            "SELECT hash, account, key_id, sealed FROM passkeys WHERE sealed IS NOT NULL",
        )?;
        let rows = select
            .query_map([], SealedPasskey::of)?
            .collect::<rusqlite::Result<_>>()?;
        Ok(rows)
    }

    /// Replaces a server-held passkey's sealed value, as after a sign-in moved its sign count.
    pub fn reseal_passkey(&mut self, hash: &Hash, key_id: &KeyId, sealed: &[u8]) -> Result<()> {
        self.conn.execute(
            "UPDATE passkeys SET key_id = ?2, sealed = ?3 WHERE hash = ?1 AND sealed IS NOT NULL",
            params![hash, key_id, sealed],
        )?;
        Ok(())
    }

    /// The account's passkeys, newest first.
    pub fn passkeys(&self, account: &str) -> Result<Vec<Listed>> {
        let mut select = self.conn.prepare_cached(
            "SELECT hash, sealed IS NOT NULL, created_at FROM passkeys WHERE account = ?1
             ORDER BY created_at DESC, hash",
        )?;
        let listed = select
            .query_map([account], |row| {
                Ok(Listed {
                    hash: row.get(0)?,
                    held: row.get(1)?,
                    created_at: row.get(2)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        Ok(listed)
    }

    /// Removes the account's passkey under `hash`, of either kind; false when the account stores
    /// none there.
    pub fn delete_passkey(&mut self, account: &str, hash: &Hash) -> Result<bool> {
        let removed = self.conn.execute(
            "DELETE FROM passkeys WHERE hash = ?1 AND account = ?2",
            params![hash, account],
        )?;
        Ok(removed > 0)
    }

    /// Removes the account, its records and its passkeys.
    pub fn delete_account(&mut self, account: &str) -> Result<()> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute("DELETE FROM records WHERE account = ?1", [account])?;
        tx.execute("DELETE FROM passkeys WHERE account = ?1", [account])?;
        tx.execute("DELETE FROM accounts WHERE id = ?1", [account])?;
        tx.commit()?;
        Ok(())
    }

    pub fn create_invite(
        &mut self,
        hash: &Hash,
        uses: i64,
        expires_at: Option<i64>,
        now: i64,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO invites (hash, uses_left, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![hash, uses, expires_at, now],
        )?;
        Ok(())
    }

    /// Every invite, newest first.
    pub fn invites(&self) -> Result<Vec<Invite>> {
        let mut select = self.conn.prepare(
            "SELECT hash, uses_left, expires_at, created_at FROM invites
             ORDER BY created_at DESC, hash",
        )?;
        let invites = select
            .query_map([], |row| {
                Ok(Invite {
                    hash: row.get(0)?,
                    uses_left: row.get(1)?,
                    expires_at: row.get(2)?,
                    created_at: row.get(3)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        Ok(invites)
    }

    /// Deletes the invites whose hash starts with `prefix`; how many it deleted.
    pub fn revoke_invites(&mut self, prefix: &[u8]) -> Result<usize> {
        let matching: Vec<Vec<u8>> = self
            .invites()?
            .into_iter()
            .filter(|invite| invite.hash.starts_with(prefix))
            .map(|invite| invite.hash.to_vec())
            .collect();
        let tx = self.conn.transaction()?;
        for hash in &matching {
            tx.execute("DELETE FROM invites WHERE hash = ?1", [hash])?;
        }
        tx.commit()?;
        Ok(matching.len())
    }

    /// Gives every account a new epoch; how many accounts there are.
    fn renew_epochs(&mut self) -> Result<usize> {
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let ids: Vec<String> = tx
            .prepare("SELECT id FROM accounts")?
            .query_map([], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        for id in &ids {
            let epoch: Epoch = random();
            tx.execute(
                "UPDATE accounts SET epoch = ?2 WHERE id = ?1",
                params![id, epoch],
            )?;
        }
        tx.commit()?;
        Ok(ids.len())
    }
}

/// Puts the database in `backup` in place of the one at `db`, and gives every account a new
/// epoch, so that each device merges its whole copy into the account rather than trust the
/// `seq` it saved from a later state. Returns how many accounts the backup holds.
///
/// It refuses with [`Error::Busy`] while a server holds the database's lock, and holds the lock
/// itself until it is done. The backup is copied whole into a file beside the database and
/// renamed over it last, so a restore cut short leaves the old database or the restored one,
/// never a mix, and running it again finishes the job.
pub fn restore(backup: &Path, db: &Path) -> Result<usize> {
    let _lock = lock(db)?;
    let mut staging = db.as_os_str().to_owned();
    staging.push(".restoring");
    let staging = PathBuf::from(staging);
    remove_if_present(&staging)?;
    let staged = stage(backup, &staging);
    if staged.is_err() {
        let _ = remove_if_present(&staging);
    }
    let accounts = staged?;
    // A WAL left from the old database would be replayed into the restored one.
    for suffix in ["-wal", "-shm"] {
        let mut path = db.as_os_str().to_owned();
        path.push(suffix);
        remove_if_present(Path::new(&path))?;
    }
    std::fs::rename(&staging, db)?;
    if let Some(dir) = db.parent().filter(|d| !d.as_os_str().is_empty()) {
        File::open(dir)?.sync_all()?;
    }
    Ok(accounts)
}

/// Copies the backup into `staging`, brings its schema up to date and renews its epochs.
fn stage(backup: &Path, staging: &Path) -> Result<usize> {
    {
        let source = Connection::open_with_flags(backup, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        // Copies a consistent snapshot, the backup's own WAL included, into one file.
        source.execute("VACUUM INTO ?1", [staging.as_os_str().to_string_lossy()])?;
    }
    let mut store = Store {
        conn: Connection::open(staging)?,
    };
    store.migrate(true).map_err(|e| match e {
        Error::Foreign(_) => Error::Foreign(backup.into()),
        e => e,
    })?;
    store.renew_epochs()
}

fn remove_if_present(path: &Path) -> io::Result<()> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// Compares two digests in time that does not depend on where they differ.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Scratch(PathBuf);

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn scratch() -> Scratch {
        let tag: [u8; 8] = random();
        let name: String = tag.iter().map(|b| format!("{b:02x}")).collect();
        let dir = std::env::temp_dir().join(format!("caissa-store-{name}"));
        std::fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }

    fn epoch(store: &mut Store, account: &str) -> Epoch {
        store.changes(account, 0, 10, 1 << 20).unwrap().epoch
    }

    fn write(name: u8, base: i64, blob: &str) -> Write {
        Write {
            name: [name; 16],
            base,
            blob: blob.into(),
        }
    }

    #[test]
    fn restores_a_backup_and_gives_every_account_a_new_epoch() {
        let dir = scratch();
        let db = dir.0.join("caissa.db");
        let backup = dir.0.join("backup.db");
        let mut store = Store::open(&db).unwrap();
        for id in ["a", "b"] {
            store.create_account(id, &[1; 32], None, 0).unwrap();
            store
                .push(id, &[write(1, 0, "before the backup")], 1 << 20)
                .unwrap()
                .unwrap();
        }
        let before = [epoch(&mut store, "a"), epoch(&mut store, "b")];
        store
            .conn
            .execute("VACUUM INTO ?1", [backup.to_str().unwrap()])
            .unwrap();
        // Written after the backup, so lost by the restore.
        store
            .push("a", &[write(1, 1, "after the backup")], 1 << 20)
            .unwrap()
            .unwrap();
        store.create_account("c", &[1; 32], None, 0).unwrap();
        drop(store);

        // A running server holds the lock.
        let held = lock(&db).unwrap();
        assert!(matches!(restore(&backup, &db), Err(Error::Busy(_))));
        drop(held);

        assert_eq!(restore(&backup, &db).unwrap(), 2);
        let mut store = Store::open(&db).unwrap();
        let after = [epoch(&mut store, "a"), epoch(&mut store, "b")];
        assert!(after[0] != before[0] && after[1] != before[1] && after[0] != after[1]);
        let page = store.changes("a", 0, 10, 1 << 20).unwrap();
        assert_eq!(page.seq, 1);
        assert_eq!(
            page.records[0].blob.as_deref(),
            Some(&b"before the backup"[..])
        );
        assert!(!store.authenticate("c", &[1; 32]).unwrap());
        drop(store);

        // Run again, it converges to the backup with yet another epoch.
        assert_eq!(restore(&backup, &db).unwrap(), 2);
        let mut store = Store::open(&db).unwrap();
        assert_ne!(epoch(&mut store, "a"), after[0]);
        assert!(!dir.0.join("caissa.db.restoring").exists());
    }

    #[test]
    fn refuses_to_restore_a_database_caissa_did_not_write() {
        let dir = scratch();
        let foreign = dir.0.join("foreign.db");
        Connection::open(&foreign)
            .unwrap()
            .execute_batch("CREATE TABLE t (x)")
            .unwrap();
        let db = dir.0.join("caissa.db");
        assert!(matches!(restore(&foreign, &db), Err(Error::Foreign(_))));
        assert!(!db.exists());
        assert!(!dir.0.join("caissa.db.restoring").exists());
    }

    #[test]
    fn keeps_end_to_end_passkeys_through_the_migration_to_server_held_ones() {
        let dir = scratch();
        let db = dir.0.join("caissa.db");
        {
            let conn = Connection::open(&db).unwrap();
            conn.execute_batch(MIGRATIONS[0]).unwrap();
            conn.execute_batch(
                "CREATE TABLE migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
                 INSERT INTO migrations VALUES (1, 0);
                 INSERT INTO passkeys VALUES (x'0707070707070707070707070707070707070707070707070707070707070707', 'a', x'09', 0);",
            )
            .unwrap();
        }
        let mut store = Store::open(&db).unwrap();
        assert_eq!(store.passkey(&[7; 32]).unwrap(), Some(vec![9]));
        // A row is one kind or the other, never both and never neither.
        let held = Kept::Sealed {
            key_id: [1; 8],
            sealed: vec![2],
        };
        assert_eq!(
            store.put_passkey("a", &[8; 32], &held, 20, 0).unwrap(),
            PasskeyPut::Stored
        );
        let both = "UPDATE passkeys SET wrapped = x'01' WHERE sealed IS NOT NULL";
        assert!(store.conn.execute(both, []).is_err());
        let neither = "UPDATE passkeys SET wrapped = NULL";
        assert!(store.conn.execute(neither, []).is_err());
        assert_eq!(store.passkey(&[8; 32]).unwrap(), None);
        assert_eq!(store.passkeys("a").unwrap().len(), 2);
    }

    #[test]
    fn refuses_a_database_from_a_newer_caissa() {
        let dir = scratch();
        let db = dir.0.join("caissa.db");
        drop(Store::open(&db).unwrap());
        Connection::open(&db)
            .unwrap()
            .execute("INSERT INTO migrations VALUES (99, 0)", [])
            .unwrap();
        assert!(matches!(
            Store::open(&db),
            Err(Error::Newer { found: 99, .. })
        ));
    }

    #[test]
    fn stamps_each_accepted_write_with_the_next_seq_and_counts_its_bytes() {
        let dir = scratch();
        let mut store = Store::open(&dir.0.join("caissa.db")).unwrap();
        store.create_account("a", &[1; 32], None, 0).unwrap();
        let pushed = store
            .push(
                "a",
                &[
                    write(1, 0, "four"),
                    write(1, 0, "lost"),
                    write(1, 1, "six!!!"),
                ],
                1 << 20,
            )
            .unwrap()
            .unwrap();
        let seqs: Vec<(i64, i64)> = pushed.accepted.iter().map(|a| (a.rev, a.seq)).collect();
        assert_eq!(seqs, [(1, 1), (2, 2)]);
        // The lost write sees the record as the whole push left it.
        assert_eq!(pushed.rejected[0].rev, 2);
        let page = store.changes("a", 0, 10, 1 << 20).unwrap();
        assert_eq!((page.seq, page.bytes), (2, 6));
    }
}
