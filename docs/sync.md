# Accounts and sync

caissa keeps every game, puzzle and setting on the device. Sync copies them between a player's
devices through the `caissa` server. Each device keeps a full copy and works offline, and a
device syncs whenever it is online. The devices encrypt every record before it leaves them, so
the server can neither read nor alter the games. The one exception is a passkey whose password
manager cannot keep the sync key end to end: the player may let the server keep the key for it,
and the server can then read that account (see [Passkeys](#passkeys)).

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

The sync key leaves a device in clear only when the player shows it, or when the player lets
the server keep it for a passkey. It can appear as a link,
`https://<host>/account/link#<base64url key>`, as the QR code of that link, or as the
43-character key.

### Passkeys

A passkey can carry the sync key to a new device. Apple Passwords, Google Password Manager and
Bitwarden sync passkeys between a player's devices, so a new phone signs in with Face ID and no
other device. A passkey keeps the key in one of two ways:

| Kind        | Who can unwrap the sync key | Needs                        |
| ----------- | --------------------------- | ---------------------------- |
| End to end  | Only the authenticator      | The WebAuthn `prf` extension |
| Server-held | The server, after a check   | The player's consent         |

Some password managers have no `prf`, such as Bitwarden on iPhone and in Firefox-based
browsers. Their passkeys can only be server-held.

1. **Add a passkey.** The app asks the server for a registration challenge, then creates a
   discoverable credential for the host with that challenge and the `prf` extension. It then
   runs one assertion with the new credential that evaluates PRF on the fixed salt
   `SHA-256("caissa sync passkey")`, whatever the creation said of `prf`: some password
   managers leave it out of a new credential's results yet run it on an assertion.
   - With a PRF output, the 32 bytes give a wrapping key through HKDF-SHA-256 with the info
     `caissa sync passkey`. The app stores `nonce ‖ AES-GCM(wrapping key, sync key)` on the
     server under `SHA-256(credential id)`. The server never verifies this passkey: the
     wrapped key is useless without the PRF output, and only the authenticator can compute
     that.
   - Without a PRF output, the app asks the player first. It says that caissa's server will
     keep the sync key for this passkey and could read the account's synced games, and that
     scanning a code links a device without that. When the player agrees, the app sends the
     credential's attestation and the sync key to the server, which verifies the attestation
     and keeps the key (see [Server-held passkeys](#server-held-passkeys)). When the player
     declines, nothing is stored, and the app tells the password manager the credential is
     unknown where the browser can (`PublicKeyCredential.signalUnknownCredential`).
2. **Sign in with a passkey.** The app asks the server for a sign-in challenge and runs an
   assertion with it, with no allowed credentials, so the player picks the passkey, and with
   PRF on the same salt.
   - With a PRF output, the app fetches the wrapped key by the credential id's hash and
     unwraps it.
   - Otherwise, or when the server holds no wrapped key under the hash, the app sends the
     assertion to the server, which verifies it and answers the sync key.

   Either way, the app takes the key only when it derives the account id that the assertion's
   user handle names. The authenticator gives the user handle, the account id the passkey was
   made with, so a server cannot sign a device in to an account of its own choosing and sync the
   device's games into it. An assertion with no user handle signs in to nothing.

**More › Account** lists the account's passkeys, each as end to end or as held by the
server, and deletes any of them. Deleting a passkey, or the account, deletes what the server
keeps for it.

#### Server-held passkeys

The server checks a new server-held passkey as WebAuthn's registration ceremony lays out, with
the `webauthn-rs` crate:

- the challenge is one the server issued for this account in the last 5 minutes, and not yet
  used: each challenge is taken on its first use, whatever the outcome;
- the client data's type is `webauthn.create`, its challenge is that challenge, and its origin is
  the origin the challenge was issued to, one of `caissa serve`'s `--origin`s;
- the RP ID hash is `SHA-256` of that origin's host;
- the user present and user verified flags are set;
- the public key is ES256, ES384 or RS256;
- the sync key derives the account the bearer token names.

It then keeps the credential, as `webauthn-rs` serializes it with its public key and sign count,
and the sync key, sealed together under a server key (see [The server key](#the-server-key)).

A sign-in is checked the same way against the stored credential: a challenge issued for sign-in
in the last 5 minutes and not yet used, the type `webauthn.get`, the origin, the RP ID hash, both
flags, the signature over the authenticator data and the client data's hash, and the sign
count, which must be above the stored one unless both are zero. The signature is what ties the
assertion to the passkey: it covers neither the credential id nor the user handle, but it only
verifies under the public key stored for that credential. The server also refuses a user handle
other than the account id the passkey was added for, as WebAuthn's ceremony asks. That check
guards nothing on its own, since anyone who sends the assertion can change the user handle; it
keeps the server from answering a key the app would refuse. When every check passes, the server
answers the sync key and stores the new sign count. Any failure answers the same `passkey_refused`, so a guesser cannot tell an unknown
credential from a bad signature, and every request counts against the address's request rate.

So a server-held passkey trades away what end-to-end encryption gives that account: the server,
or whoever runs it or takes it over with its server key, can unwrap the sync key and read and
alter every record. A copy of the database alone does not reveal the key. The server forgets it
when the passkey or the account is deleted. Every end-to-end passkey and every account without a
server-held passkey keeps the guarantees above.

### Linking a device

On iOS, a home screen app has its own storage, apart from Safari. A QR code read by the Camera
app opens its link in Safari, which would sign Safari in and leave the app as it was. So caissa
reads QR codes itself:

- **Scan a code.** The app opens the camera and reads the QR code that another signed-in device
  shows. It uses `BarcodeDetector` where the browser has it and a decoder it loads on demand
  everywhere else. The site's `Permissions-Policy` header allows the camera for its own origin.
- **Paste a link or key.** For a device with no camera, such as most desktops.
- **Use a passkey.** As above.

A link opened in the app asks before it links the device, since anyone can send one. A key of
another account than the device's own asks before the device switches, because the device's
games, puzzles and settings then join that account too.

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

All routes live under `/sync/v1` and take the account id and the auth token as
`Authorization: Bearer <id>.<auth>`, except the routes a device without an account needs.

| Route                                    | Does                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET /sync/v1`                           | The signup mode. No auth.                                                                              |
| `POST /sync/v1/accounts`                 | Creates an account from `{id, auth, invite?}`. No auth.                                                |
| `GET /sync/v1/changes?since=<seq>`       | Every record written after `seq`, oldest first, in pages, with the account's `epoch` and latest `seq`. |
| `POST /sync/v1/push`                     | Writes records. Each write names the `rev` it started from.                                            |
| `PUT`, `DELETE /sync/v1/passkeys/<hash>` | Stores an end-to-end passkey's wrapped key, or removes either kind of passkey.                         |
| `GET /sync/v1/passkeys/<hash>`           | Reads a wrapped sync key. No auth.                                                                     |
| `GET /sync/v1/passkeys`                  | Lists the account's passkeys.                                                                          |
| `POST /sync/v1/passkeys/registrations`   | A challenge for adding a server-held passkey.                                                          |
| `POST /sync/v1/passkeys`                 | Verifies a new server-held passkey and keeps the sync key for it.                                      |
| `POST /sync/v1/passkeys/sign-ins`        | A challenge for signing in with a passkey. No auth.                                                    |
| `POST /sync/v1/passkeys/assertions`      | Verifies a server-held passkey's assertion and answers the sync key. No auth.                          |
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

### Encoding

Every request and response body is JSON, sent as `application/json`. Every binary value in it is
unpadded base64url, and the server rejects padding and stray trailing bits:

| Value        | Bytes    | Characters | Is                                                         |
| ------------ | -------- | ---------- | ---------------------------------------------------------- |
| Account id   | 16       | 22         | The HKDF output for `caissa sync id`.                      |
| Auth token   | 32       | 43         | The HKDF output for `caissa sync auth`.                    |
| Record name  | 16       | 22         | The first 16 bytes of the record's HMAC.                   |
| Epoch        | 16       | 22         | Random, from the server.                                   |
| Passkey hash | 32       | 43         | `SHA-256(credential id)`, in the path.                     |
| Blob         | 1–64 KiB | any        | `nonce ‖ AES-GCM(…)`. The cap is `--max-blob-bytes`.       |
| Wrapped key  | 1–256    | any        | `AES-GCM(wrapping key, sync key)` with its nonce in front. |
| Challenge    | 32       | 43         | Random, from the server, for one WebAuthn ceremony.        |
| Sync key     | 32       | 43         | The account's sync key, for a server-held passkey only.    |

The bearer token is the account id and the auth token joined by a dot, both base64url as above.
The server stores `SHA-256` of the 32 auth token bytes.

`rev` and `seq` are whole numbers from 0. A record the account does not hold has `rev` 0.

### Errors

An error answers with its status and `{"error":"<code>"}`:

| Status | Code                | When                                                                                      |
| ------ | ------------------- | ----------------------------------------------------------------------------------------- |
| 400    | `bad_request`       | The body or the query is malformed: bad JSON, a missing field, a value of the wrong size. |
| 401    | `unauthorized`      | No bearer token, a malformed one, an unknown account or a wrong auth token.               |
| 403    | `invite_required`   | `invite` mode, and the account creation carries no invite.                                |
| 403    | `invite_invalid`    | The invite is unknown, used up or expired.                                                |
| 403    | `passkey_refused`   | A server-held passkey's attestation or assertion did not verify, for any reason.          |
| 404    | `not_found`         | No wrapped key under the hash, or none of this account's.                                 |
| 404    | `not_found`         | A challenge asked for from an origin that is not one of the server's `--origin`s.         |
| 409    | `account_exists`    | The account id is taken with another auth token.                                          |
| 409    | `passkey_taken`     | Another account stores a wrapped key under the hash.                                      |
| 409    | `too_many_passkeys` | The account holds 20 wrapped keys.                                                        |
| 413    | `account_full`      | The push would leave the account over its byte cap and larger than before.                |
| 413    | `blob_too_large`    | A blob is over `--max-blob-bytes`.                                                        |
| 413    | `request_too_large` | The body is over `--max-request-bytes`.                                                   |
| 429    | `too_many_requests` | The address is over its request rate. `Retry-After` gives the seconds to wait.            |
| 429    | `too_many_accounts` | `open` mode, and the address has created its accounts for the hour.                       |
| 500    | `internal`          | The server failed; the request may be sent again.                                         |

A 401 also carries `WWW-Authenticate: Bearer`. With `--signup off`, every path under
`/sync/v1` answers a plain 404. A 413 for `account_full` or `blob_too_large` refuses the whole
push, and none of its writes apply.

### Routes

**`GET /sync/v1`** answers 200:

```json
{ "signup": "invite" }
```

`signup` is `"invite"` or `"open"`.

**`POST /sync/v1/accounts`** takes:

```json
{ "id": "<account id>", "auth": "<auth token>", "invite": "abcde-fghij-kmnpq-rstuv" }
```

`invite` is needed in `invite` mode and ignored in `open` mode. The server reads it in any case,
with or without the dashes, so a person can type it. A new account answers 201:

```json
{ "epoch": "<epoch>" }
```

When the account exists with the same auth token, as when a device sends the request again after
losing the answer, it answers 200 with the same body and spends no use of the invite.

**`GET /sync/v1/changes?since=<seq>`** answers 200 with one page:

```json
{
	"epoch": "<epoch>",
	"seq": 5000,
	"next": 1000,
	"bytes": 4210688,
	"maxBytes": 67108864,
	"records": [{ "name": "<name>", "rev": 3, "seq": 1, "blob": "<blob>" }]
}
```

- `records` are the account's records whose `seq` is above `since`, in `seq` order. A page holds
  at most 1,000 records, and ends after the record that takes its blobs past 1 MiB.
- `seq` is the account's latest `seq`.
- `next` is the `seq` to save once the page is applied, and to send as `since` for the next
  page. The device asks again while `next` is below `seq`. On the last page, `next` equals
  `seq`.
- `bytes` is what the account's blobs take, and `maxBytes` is the account's cap.

A record written again since an earlier page comes back in a later one with its new `seq`.

**`POST /sync/v1/push`** takes:

```json
{ "writes": [{ "name": "<name>", "base": 2, "blob": "<blob>" }] }
```

`base` is the `rev` the write started from, 0 for a record the device has never seen on the
server. The blob's associated data binds `base + 1`, the `rev` the write creates. The server
applies the writes in order, in one transaction, and answers 200:

```json
{
	"epoch": "<epoch>",
	"accepted": [{ "name": "<name>", "rev": 3, "seq": 5001 }],
	"rejected": [{ "name": "<name>", "rev": 7, "seq": 4990, "blob": "<blob>" }]
}
```

- `accepted` holds each applied write with the `rev` and `seq` it gave the record.
- `rejected` holds the server's current version of each record whose `rev` was not the write's
  `base`, as the whole push left it. A record the account does not hold comes back as
  `{"name": "<name>", "rev": 0, "seq": 0, "blob": null}`.

A name that appears twice in one push is two writes, and the second meets the first's `rev`.

**`PUT /sync/v1/passkeys/<hash>`** takes `{"wrapped": "<wrapped key>"}` and answers 204. It
replaces the account's own passkey under that hash.

**`GET /sync/v1/passkeys/<hash>`** answers 200 with `{"wrapped": "<wrapped key>"}`, or 404, as
it does for a server-held passkey.

**`DELETE /sync/v1/passkeys/<hash>`** answers 204, or 404 when the account stores no passkey
there. It deletes either kind.

**`GET /sync/v1/passkeys`** answers 200 with the account's passkeys, newest first:

```json
{ "passkeys": [{ "hash": "<passkey hash>", "held": true, "created": 1733270400 }] }
```

`held` is true for a server-held passkey, and `created` is when the server stored it, in seconds
since the Unix epoch.

**`POST /sync/v1/passkeys/registrations`** and **`POST /sync/v1/passkeys/sign-ins`** take an
empty body, `{}`, and answer 200:

```json
{ "challenge": "<challenge>" }
```

The challenge works for one ceremony, for 5 minutes, from the origin in the request's `Origin`
header. A registration challenge works only for the account that asked for it. A request whose
`Origin` is not one of the server's `--origin`s answers 404 `not_found`, and the app then offers
end-to-end passkeys only. A browser sends `Origin` with every `POST`, which is why these are not
`GET`s. The server keeps at most 100,000 open challenges, and 32 for one address, counted as the
request rate counts it, and answers 429 `too_many_requests` past either. When the app gets no
challenge, for that or any other reason, it runs the ceremony with a random challenge of its
own. An end-to-end passkey works with that, since the server checks none of its ceremonies; a
passkey without PRF then fails with the server's error.

**`POST /sync/v1/passkeys`** takes the challenge, the sync key and the credential that
`navigator.credentials.create()` gave, with each binary field in base64url:

```json
{
	"challenge": "<challenge>",
	"key": "<sync key>",
	"credential": {
		"id": "<credential id>",
		"rawId": "<credential id>",
		"type": "public-key",
		"response": { "clientDataJSON": "<…>", "attestationObject": "<…>" }
	}
}
```

It answers 201 with `{"hash": "<passkey hash>"}`, or 403 `passkey_refused`, or 409
`passkey_taken` or `too_many_passkeys` as `PUT` does.

**`POST /sync/v1/passkeys/assertions`** takes the challenge and the credential that
`navigator.credentials.get()` gave:

```json
{
	"challenge": "<challenge>",
	"credential": {
		"id": "<credential id>",
		"rawId": "<credential id>",
		"type": "public-key",
		"response": {
			"clientDataJSON": "<…>",
			"authenticatorData": "<…>",
			"signature": "<…>",
			"userHandle": "<account id>"
		}
	}
}
```

It answers 200 with `{"key": "<sync key>"}`, or 403 `passkey_refused`.

**`DELETE /sync/v1/account`** deletes the account, its records and its passkeys, server-held
ones included, and answers 204. The same sync key can then create the account again, empty and in a new epoch.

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
passkeys (hash BLOB PRIMARY KEY, account TEXT, created_at INTEGER,
          wrapped BLOB,                 -- an end-to-end passkey's wrapped key
          sealed BLOB, key_id BLOB)     -- a server-held passkey's credential and sync key
invites  (hash BLOB PRIMARY KEY, uses_left INTEGER, expires_at INTEGER, created_at INTEGER)
migrations (version INTEGER PRIMARY KEY, applied_at INTEGER)
```

A passkey row holds `wrapped` or both of `sealed` and `key_id`, never both kinds. The database
is `--db`, or `caissa.db` in `$STATE_DIRECTORY`. It runs in WAL mode, so the admin
commands work beside a running server, and syncs every commit to disk before the server answers.
A device saves the `seq` of a write the server accepted, so a server that lost that write would
later hand its `seq` to another record, which the device would skip. Each schema change is a
numbered step in `migrations`, applied when the binary opens the database. A binary refuses a
database whose schema is newer than it knows.

The server caps each account's stored bytes, each blob's size, requests per address, and, in
`open` mode, accounts created per address. A write past the account's cap is refused with 413,
and the app says sync storage is full. A deletion's blob is small, so deleting games frees
space: a push that leaves the account smaller always goes through. Each cap is a flag of
`caissa serve`:

| Flag                    | Default | Why                                                                                       |
| ----------------------- | ------- | ----------------------------------------------------------------------------------------- |
| `--max-account-bytes`   | 64 MiB  | About 30,000 games of 2 KB, a lifetime of play, on a disk that keeps every account whole. |
| `--max-blob-bytes`      | 64 KiB  | A 600-ply game with clocks is about 10 KB of JSON.                                        |
| `--max-request-bytes`   | 1 MiB   | A push of 200 games of 1 KB is about 300 KB of JSON.                                      |
| `--requests-per-second` | 10      | A sync is a few requests every few minutes. Players behind one NAT share an address.      |
| `--request-burst`       | 120     | A first sync of a long history pushes a few dozen batches at once.                        |
| `--accounts-per-hour`   | 5       | One account per player, one more per restore after a lost server, a few per household.    |

An address is counted as the relay counts it: the proxy's `--client-ip-header` when set, and an
IPv6 address by its /56.

### The server key

A server-held passkey's row keeps `nonce ‖ AES-256-GCM(server key, {sync key, credential})`,
with the passkey hash and the account id as associated data, so a sealed value is good only in
its own row. `key_id` is the first 8 bytes of `SHA-256(server key)`, and names the key that
sealed the row. The server keys live in a file apart from the database, so a copy of the
database alone, such as a backup, hands out no sync key.

The file is `--passkey-keys`, or `passkey-keys` beside the database. It holds one server key per
line, 32 bytes in unpadded base64url. The first line seals, and every line opens. When the file
does not exist, `caissa serve` creates it, readable by its own user only, with one new key.
`caissa serve` refuses to start when the file is open to others, or to its group anywhere but the
credentials directory systemd hands the service, which only the service's user can enter.

The key file must never be backed up with the database: whoever holds both holds the sync key of
every server-held passkey. The default puts the file beside the database, where a backup of the
whole directory takes both, so a server that runs long or is backed up whole should point
`--passkey-keys` at a secret outside the database's directory, such as one its secrets manager
writes.

To rotate the key, put a new one on the first line, keep the old ones below it, and restart the
server:

```sh
head -c 32 /dev/urandom | basenc --base64url | tr -d = > passkey-keys.new
cat passkey-keys >> passkey-keys.new && mv passkey-keys.new passkey-keys
```

At start, the server seals every row again under the first key and says how many it sealed.
After that start, the old lines can go. A row sealed under a key that is no longer in the file
cannot be opened, and its passkey no longer signs in; the server says at start how many such rows
it found. Losing the file loses every server-held passkey, but no data: each device still holds
its games, and a code or a link still links a device.

### Invites

`caissa invite create [--uses N] [--expires <duration>]` prints a code such as
`abcde-fghij-kmnpq-rstuv`: 20 letters from an alphabet of 32 with no `0`, `1`, `l` or `o`, so
100 random bits. The database keeps only its SHA-256. `--uses` defaults to 1 and `--expires` to
`7d`; it takes minutes, hours, days or weeks, such as `30m` or `2w`, or `never`.
`caissa invite list` shows each invite by an id, the first 4 bytes of its hash in hex, and
`caissa invite revoke` takes a code or an id.

### Losing the server

Every device holds a full copy of its account, so the server holds no data that a device does
not. When the server no longer knows an account, the app offers to restore it from the device.
In `invite` mode, the restore needs a new invite. The restored account gets a new epoch, so
every other device then merges its whole copy into it and nothing is skipped.

A database restored from a backup goes back in time. Restore one only with `caissa restore`,
which gives every account a new epoch so that each device merges its whole copy into the
restored account. The database holds only blobs that devices encrypted and sync keys sealed
under the server key, so a backup of it can be stored anywhere the passkey keys file is not.
Take one with SQLite, as `sqlite3 caissa.db ".backup backup.db"` does; a plain copy of the file
misses what still sits in its WAL.

`caissa serve` holds an exclusive lock on `caissa.db.lock`, beside the database, for as long as
it runs, and `caissa restore` takes the same lock or refuses. SQLite's own locks cannot tell
whether a server runs, since a server between requests holds none. The kernel drops the lock
when the process ends, so a crash never leaves it held. The restore copies the backup into
`caissa.db.restoring`, renews the epochs there, and renames it over the database last, so a
restore cut short leaves the old database or the restored one, and running it again finishes.
