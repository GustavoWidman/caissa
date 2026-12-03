//! The commands a host runs against the sync database: invites and restoring a backup.

use std::path::PathBuf;

use clap::Subcommand;

use crate::store::{self, Store};
use crate::sync::{INVITE_ALPHABET, INVITE_LENGTH, invite_hash, new_invite_code};

/// Where the sync database lives.
#[derive(clap::Args, Clone, Debug)]
pub struct Db {
    /// The sync database; defaults to caissa.db in $STATE_DIRECTORY, which systemd sets for a
    /// service with a StateDirectory
    #[arg(long = "db", value_name = "PATH")]
    path: Option<PathBuf>,
}

impl Db {
    pub fn path(&self) -> Result<PathBuf, String> {
        if let Some(path) = &self.path {
            return Ok(path.clone());
        }
        // systemd joins several state directories with colons; the first is the service's own.
        let dir = std::env::var_os("STATE_DIRECTORY")
            .and_then(|dirs| dirs.to_str()?.split(':').next().map(PathBuf::from))
            .filter(|dir| !dir.as_os_str().is_empty())
            .ok_or("no --db given, and STATE_DIRECTORY is not set")?;
        Ok(dir.join("caissa.db"))
    }
}

#[derive(Subcommand)]
pub enum Invite {
    /// Print a new invite code; the database keeps only its hash
    Create {
        /// Accounts the code may create
        #[arg(long, value_name = "N", default_value_t = 1, value_parser = clap::value_parser!(i64).range(1..))]
        uses: i64,
        /// How long the code works: minutes, hours, days or weeks, such as 30m, 12h, 7d or 2w;
        /// or never
        #[arg(long, value_name = "DURATION", default_value = "7d", value_parser = parse_expiry)]
        expires: Expiry,
        #[command(flatten)]
        db: Db,
    },
    /// List every invite by its id, the start of its hash, with its uses left and expiry
    List {
        #[command(flatten)]
        db: Db,
    },
    /// Delete an invite, named by its code or by its id from `invite list`
    Revoke {
        #[arg(value_name = "CODE_OR_ID")]
        invite: String,
        #[command(flatten)]
        db: Db,
    },
}

#[derive(Clone, Copy, Debug)]
pub enum Expiry {
    Never,
    After(i64),
}

fn parse_expiry(text: &str) -> Result<Expiry, String> {
    if text == "never" {
        return Ok(Expiry::Never);
    }
    let split = text.len().saturating_sub(1);
    let (count, unit) = text.split_at(split);
    let unit = match unit {
        "m" => 60,
        "h" => 60 * 60,
        "d" => 24 * 60 * 60,
        "w" => 7 * 24 * 60 * 60,
        _ => return Err("end it with m, h, d or w, as in 7d, or say never".into()),
    };
    let count: i64 = count
        .parse()
        .ok()
        .filter(|&n| n > 0)
        .ok_or("start it with a whole number above 0, as in 7d")?;
    count
        .checked_mul(unit)
        .map(Expiry::After)
        .ok_or_else(|| "too long".into())
}

/// The characters of an invite's id: the first 4 bytes of its hash, in hex.
const ID_BYTES: usize = 4;

impl Invite {
    pub fn run(self) -> Result<(), Box<dyn std::error::Error>> {
        match self {
            Invite::Create { uses, expires, db } => {
                let mut store = Store::open(&db.path()?)?;
                let code = new_invite_code();
                let now = store::now();
                let expires_at = match expires {
                    Expiry::Never => None,
                    Expiry::After(seconds) => Some(now + seconds),
                };
                store.create_invite(&invite_hash(&code), uses, expires_at, now)?;
                println!("{code}");
            }
            Invite::List { db } => {
                let store = Store::open(&db.path()?)?;
                println!(
                    "{:<10} {:>9}  {:<20}  CREATED",
                    "ID", "USES LEFT", "EXPIRES"
                );
                for invite in store.invites()? {
                    let expires = invite.expires_at.map_or("never".into(), utc);
                    println!(
                        "{:<10} {:>9}  {:<20}  {}",
                        hex(&invite.hash[..ID_BYTES]),
                        invite.uses_left,
                        expires,
                        utc(invite.created_at)
                    );
                }
            }
            Invite::Revoke { invite, db } => {
                let prefix =
                    match id_of(&invite) {
                        Some(id) => id.to_vec(),
                        None if is_code(&invite) => invite_hash(&invite).to_vec(),
                        None => return Err(format!(
                            "{invite} is neither an invite code nor an id from caissa invite list"
                        )
                        .into()),
                    };
                let mut store = Store::open(&db.path()?)?;
                match store.revoke_invites(&prefix)? {
                    0 => return Err("no such invite".into()),
                    n => println!("revoked {n}"),
                }
            }
        }
        Ok(())
    }
}

/// The hash prefix an id from `invite list` names.
fn id_of(text: &str) -> Option<[u8; ID_BYTES]> {
    if text.len() != ID_BYTES * 2 {
        return None;
    }
    let mut id = [0; ID_BYTES];
    for (i, byte) in id.iter_mut().enumerate() {
        *byte = u8::from_str_radix(text.get(i * 2..i * 2 + 2)?, 16).ok()?;
    }
    Some(id)
}

fn is_code(text: &str) -> bool {
    let letters: Vec<u8> = text
        .bytes()
        .filter(u8::is_ascii_alphanumeric)
        .map(|b| b.to_ascii_lowercase())
        .collect();
    letters.len() == INVITE_LENGTH && letters.iter().all(|b| INVITE_ALPHABET.contains(b))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A Unix time as `YYYY-MM-DD HH:MM UTC`.
fn utc(seconds: i64) -> String {
    let (days, rest) = (seconds.div_euclid(86_400), seconds.rem_euclid(86_400));
    // Howard Hinnant's days-to-civil.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02} {:02}:{:02} UTC",
        rest / 3600,
        rest % 3600 / 60
    )
}

#[derive(clap::Args)]
pub struct Restore {
    /// The backup: a copy of the database, such as one sqlite3's .backup wrote
    #[arg(value_name = "BACKUP")]
    backup: PathBuf,
    #[command(flatten)]
    db: Db,
}

impl Restore {
    pub fn run(self) -> Result<(), Box<dyn std::error::Error>> {
        let db = self.db.path()?;
        let accounts = store::restore(&self.backup, &db)?;
        println!(
            "restored {} into {}; {accounts} accounts have a new epoch",
            self.backup.display(),
            db.display()
        );
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_a_unix_time_in_utc() {
        assert_eq!(utc(0), "1970-01-01 00:00 UTC");
        assert_eq!(utc(951_782_400), "2000-02-29 00:00 UTC");
        assert_eq!(utc(1_796_299_199), "2026-12-03 11:59 UTC");
    }

    #[test]
    fn reads_an_expiry() {
        assert!(matches!(parse_expiry("30m"), Ok(Expiry::After(1800))));
        assert!(matches!(parse_expiry("2w"), Ok(Expiry::After(1_209_600))));
        assert!(matches!(parse_expiry("never"), Ok(Expiry::Never)));
        for bad in ["", "d", "0d", "-1d", "7", "7y", "1.5h"] {
            assert!(parse_expiry(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn tells_an_invite_code_from_an_id() {
        let code = new_invite_code();
        assert!(is_code(&code) && is_code(&code.to_uppercase().replace('-', " ")));
        assert_eq!(id_of("0a1b2c3d"), Some([0x0a, 0x1b, 0x2c, 0x3d]));
        assert_eq!(id_of(&code), None);
        assert!(!is_code("0a1b2c3d"));
    }
}
