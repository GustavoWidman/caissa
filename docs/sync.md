# Accounts and sync

caissa keeps every game, puzzle and setting on the device. Sync copies them between a player's
devices through the `caissa` server. Each device keeps a full copy and works offline, and a
device syncs whenever it is online. The devices encrypt every record before it leaves them, so
the server can neither read nor alter the games.

## What a host chooses

The `caissa` binary runs the relay for games between friends and, optionally, sync. The host
chooses how accounts are created:

| `--signup`      | Accounts                                                                              |
| --------------- | ------------------------------------------------------------------------------------- |
| `off` (default) | No sync. The `/sync/v1` routes answer 404, and the app shows no account screens.      |
| `invite`        | A new account needs an invite code that the host creates with `caissa invite create`. |
| `open`          | Anyone can create an account, within per-address limits.                              |

A host can also serve the static site with no server at all. The app shows the account screens
only when `GET /sync/v1` answers with a mode, `{"signup":"invite"}` or `{"signup":"open"}`.

The server owns every path under `/sync/v1/` and `/relay/`. The app's own pages live elsewhere,
under `/account/`.

## Keys

An account is one random 32-byte **sync key**. Every other secret derives from it with
HKDF-SHA-256, so a device that holds the sync key holds the whole account:

| Derived value | HKDF info          | Use                                                                 |
| ------------- | ------------------ | ------------------------------------------------------------------- |
| Account id    | `caissa sync id`   | Names the account on the server. 16 bytes, base64url.               |
| Auth token    | `caissa sync auth` | The bearer token for every request. The server stores its SHA-256.  |
| Data key      | `caissa sync data` | The AES-256-GCM key for every record.                               |
| Name key      | `caissa sync name` | The HMAC-SHA-256 key that turns a record's id into its server name. |

A record's server name is the first 16 bytes of `HMAC(name key, "<kind>:<id>")`, so the server
sees neither the kind nor the id. Its blob is `nonce ‖ AES-GCM(data key, nonce, padded JSON)`.
The associated data is the server name and the record's `rev`, the version number the write
creates. So the server cannot move a blob to another name, and it cannot pass an old version
off as a newer one.

What the server can see:

- how many records an account holds,
- each blob's size, padded up to a multiple of 512 bytes,
- when each record changes.

It cannot see moves, names, results, settings or which records are games. A device rejects a
record whose `rev` is lower than one it has already seen.

The sync key leaves a device in clear only when the player shows it. It can appear as a link,
`https://<host>/account/link#<base64url key>`, as the QR code of that link, or as the
43-character key.

### Passkeys

A passkey can carry the sync key to a new device. Apple Passwords and Google Password Manager
sync passkeys between a player's devices, so a new phone signs in with Face ID and no other
device.

1. **Add a passkey.** The app creates a discoverable credential for the host with the `prf`
   extension. It then runs one assertion that evaluates PRF on the fixed salt
   `SHA-256("caissa sync passkey")`. The 32-byte output gives a wrapping key through HKDF. The
   app stores `AES-GCM(wrapping key, sync key)` on the server under `SHA-256(credential id)`.
2. **Sign in with a passkey.** The app runs an assertion with no allowed credentials, so the
   player picks the passkey. It reads the credential id and the PRF output from the result,
   fetches the wrapped key by the credential id's hash, and unwraps it.

The server never verifies a WebAuthn assertion. The wrapped key is useless without the PRF
output, and only the authenticator can compute that.

A browser or password manager without PRF support cannot use this. The app finds out from
`getClientExtensionResults().prf.enabled` when the passkey is created. It then says passkeys do
not work on this device and offers the other ways to sign in.

### Linking a device

On iOS, a home screen app has its own storage, apart from Safari. A QR code read by the Camera
app opens its link in Safari, which would sign Safari in and leave the app as it was. So caissa
reads QR codes itself:

- **Scan a code.** The app opens the camera and reads the QR code that another signed-in device
  shows. It uses `BarcodeDetector` where the browser has it and a decoder it loads on demand
  everywhere else. The site's `Permissions-Policy` header allows the camera for its own origin.
- **Paste a link or key.** For a device with no camera, such as most desktops.
- **Use a passkey.** As above.

## What syncs

Each record is one unit on the server, so two devices contend only when they change the same
record.

| Data     | Syncs                         | Rule when both devices changed it                                                                                          |
| -------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Games    | Yes                           | See [Games](#games).                                                                                                       |
| Puzzles  | Yes                           | Of the live versions, the earlier result wins, because only a puzzle's first attempt is rated.                             |
| Settings | All but `sound` and `drawKey` | Merge field by field against the last synced copy. When both sides changed one field, the later change to that field wins. |
| Analyses | No                            | A cache, computed again on demand.                                                                                         |
| Rooms    | No                            | A friend game's room holds that game's keys and belongs to the device that plays it.                                       |

The puzzle rating is never stored. It is replayed from the puzzle results, so merged puzzle
records give the right rating on every device.

### Deletions

A deletion is a record with `deleted: true` and nothing else but its id and time. A deletion
wins over a change made before it, and a change made after it wins over the deletion.

A device syncs a deletion only for a record the account already holds. A device that erased
data before it ever linked has nothing to delete on the account, so linking it cannot remove
another device's games. **Erase all data** asks whether to erase this device only or every
device. Erasing this device signs it out and clears its database outright, and no deletion
leaves it.

### Games

A game's fields merge in two groups.

- **The record of help** joins. An assist that was on at any point on either side stays on,
  per key, in `assists` and in each side's `aids`. `hints` and `takebacks` take the larger
  count. So a game that either device played with help never counts toward the rating.
- **The game itself**, which is `moves`, `clocks` and `result`, comes from one side. When one
  side's moves extend the other's and the shorter side has no result, the longer side wins.
  With equal moves, a side with a result wins over a side without one. Every other case is a
  conflict.

So a game resigned on one device and played on by another is a conflict. Two different results
at the same move are a conflict too.

### Conflicts

When a game conflicts, the device keeps its own version and shows the conflict in **Settings ›
Account**. The player opens it and sees both versions side by side, with the position, the move
count, the result and when each was last played. The player keeps one, and the other is gone.
The record of help still joins from both. Every other record keeps syncing while a conflict
waits.

### Settings

The settings are one record, but each field merges on its own. The device keeps, beside the
settings, the time each field last changed on it. Fields inside `assists` count one by one, so
turning on one assist on the phone and turning off another on the laptop keeps both changes.
The app's settings in memory update when a sync writes new settings, so the next change made on
the device starts from the merged values.

## Protocol

All routes live under `/sync/v1` and take the auth token as `Authorization: Bearer <token>`,
except the routes a device without an account needs.

| Route                                    | Does                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET /sync/v1`                           | The signup mode. No auth.                                                                              |
| `POST /sync/v1/accounts`                 | Creates an account from `{id, auth, invite?}`. No auth.                                                |
| `GET /sync/v1/changes?since=<seq>`       | Every record written after `seq`, oldest first, in pages, with the account's `epoch` and latest `seq`. |
| `POST /sync/v1/push`                     | Writes records. Each write names the `rev` it started from.                                            |
| `PUT`, `DELETE /sync/v1/passkeys/<hash>` | Stores or removes a wrapped sync key.                                                                  |
| `GET /sync/v1/passkeys/<hash>`           | Reads a wrapped sync key. No auth.                                                                     |
| `DELETE /sync/v1/account`                | Deletes the account and every record.                                                                  |

The server gives each account a counter, `seq`. Every accepted write increments it and stamps
the record with the new value, so `changes?since=` returns what a device has not yet seen. Each
record also has its own `rev`, and a write sets it to the `rev` it started from plus one. A push
is a compare-and-set per record: the server applies a write only when the record's `rev` still
equals the one the write started from. Other writes in the same push still apply. A rejected
write comes back with the server's current version.

Each account also has an `epoch`, a random id that the server sets when it creates the account.
A device saves the epoch with its `seq`. A different epoch means the server's copy of the
account started over, so the device syncs from scratch (see [Losing the server](#losing-the-server)).

### A sync

1. Read `changes` from the device's saved `seq`, page by page. Apply each page and save the new
   `seq` in one IndexedDB transaction. When the epoch differs from the saved one, start from
   `seq` 0, forget every `rev` seen, and treat every local record as changed.
2. For each incoming record, if the device has not changed it since its last sync, take the
   server's version. Otherwise merge by the rules above. A merged record is marked changed, to
   be pushed with the server's `rev`. A conflict is saved for the player.
3. Set aside any record the device cannot read: one that fails to decrypt, or one written by a
   newer schema. The device keeps the blob and its `rev`, and reads it again after each app
   update. The account screen shows how many records wait.
4. Push every changed record that is not in conflict, with the `rev` it was based on.
5. Mark each accepted write synced, unless the record changed again during the push. Merge each
   rejected write as in step 2 and push again.

A sync can stop at any step and run again to the same result. Each step reads the state that
exists. A device marks a record synced by the change number it pushed, not by a flag, so an
edit made during a push stays pending. A retried push whose first attempt landed meets its own
write. The merge finds both sides equal and takes the server's `rev`.

A device syncs at launch, when it comes back online, when the app comes back into view, a few
seconds after a game or a puzzle changes, and every few minutes while the app is open. iOS runs
no web code while the app is closed. A Web Lock lets one tab sync at a time.

## Server

The `caissa` binary is written in Rust, with axum for HTTP and WebSockets and SQLite for
state. It replaces the Bun relay with the same wire protocol, and the relay's test suite runs
against both.

```sql
accounts (id TEXT PRIMARY KEY, auth_hash BLOB, epoch BLOB, seq INTEGER, bytes INTEGER,
          created_at INTEGER)
records  (account TEXT, name BLOB, rev INTEGER, seq INTEGER, blob BLOB,
          PRIMARY KEY (account, name))               -- and an index on (account, seq)
passkeys (hash BLOB PRIMARY KEY, account TEXT, wrapped BLOB, created_at INTEGER)
invites  (hash BLOB PRIMARY KEY, uses_left INTEGER, expires_at INTEGER, created_at INTEGER)
```

The server caps each account's stored bytes, each blob's size, requests per address, and, in
`open` mode, accounts created per address. A write past the account's cap is refused with 413,
and the app says sync storage is full. A deletion's blob is small, so deleting games frees
space.

### Losing the server

Every device holds a full copy of its account, so the server holds no data that a device does
not. When the server no longer knows an account, the app offers to restore it from the device.
In `invite` mode, the restore needs a new invite. The restored account gets a new epoch, so
every other device then merges its whole copy into it and nothing is skipped.

A database restored from a backup goes back in time. Restore one only with `caissa restore`,
which gives every account a new epoch so that each device merges its whole copy into the
restored account. The database holds only blobs that devices encrypted, so a backup of it can
be stored anywhere.
