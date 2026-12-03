# Sync delivery plan

This plan builds [accounts and sync](sync.md) as ten pull requests. Eight land in
`GustavoWidman/caissa`, and two land in `GustavoWidman/nix` to change what oracle-1 runs. The
last pull request deletes this file.

## Landing order and dependencies

| PR  | Repository | Change                                                                  | Waits for | Review before merge |
| --- | ---------- | ----------------------------------------------------------------------- | --------- | ------------------- |
| S1  | caissa     | The relay tests run against any relay command                           |           |                     |
| S2  | caissa     | The `caissa` binary: the relay in Rust, with its nix package and module | S1        |                     |
| S3  | nix        | oracle-1 runs `caissa` for the relay                                    | S2        |                     |
| S4  | caissa     | Delete the Bun relay                                                    | S3        |                     |
| S5  | caissa     | Sync routes, accounts, invites, epochs and passkey storage in `caissa`  | S2        |                     |
| S6  | caissa     | Store: change tracking, settings split, merge rules, conflicts          |           |                     |
| S7  | caissa     | Sync engine: keys, client, loop and triggers                            | S5, S6    |                     |
| S8  | caissa     | Account screens: turn on, link, scan, passkeys, sign out, erase         | S7        | Yes                 |
| S9  | caissa     | Conflict screen                                                         | S8        | Yes                 |
| S10 | nix        | oracle-1 turns sync on in `invite` mode                                 | S5, S9    |                     |

S1 and S6 branch from `main` and can run at the same time. S5 can run beside S3 and S4. Each
pull request touches only the files its section names.

## S1: the relay tests run against any relay command

- [ ] Waits for nothing.
- [ ] Edits `relay/main.ts`, `relay/server.ts`, `relay/server.test.ts`, a new
      `relay/harness.ts`, a new `relay/protocol.ts`, `src/lib/online/relay.integration.test.ts`
      and `playwright.config.ts`.
- [ ] Builds one change. The tests talk to a relay only over the network:
  - `relay/main.ts` takes a flag for every limit in `DEFAULTS`, such as `--ping-ms` and
    `--rate-per-second`.
  - With `--stats`, the relay serves its counters at `/relay/stats`. Without the flag, that
    path answers 404, so `/relay/health` still tells nothing about rooms.
  - The close codes, the subprotocol and the room naming move to `relay/protocol.ts`, which the
    tests import instead of `server.ts`.
  - The test of `clientOfAddress`, a pure function, stays an in-process unit test of
    `server.ts`. S2 carries it over as a Rust test.
  - `relay/harness.ts` picks a free port, runs `CAISSA_RELAY_CMD` with the test's flags, or
    `bun relay/main.ts` by default, and waits for `/relay/health`.
  - The integration test and `playwright.config.ts` start the relay through the same command.
- [ ] Result: `bun test ./relay` passes with and without `CAISSA_RELAY_CMD="bun relay/main.ts"`.
- [ ] Unit: `bun test ./relay` passes both ways with 29 tests, as on `main`. The integration
      test and the Playwright run pass.
- [ ] Live: n/a, nothing deployed changes.
- [ ] Perf: n/a, test code only. Carries `no-release`.

## S2: the `caissa` binary runs the relay

- [ ] Waits for S1.
- [ ] Edits a new `server/` crate, `flake.nix`, `nix/package.nix`, `nix/module.nix`,
      `nix/test.nix` and `package.json` (version).
- [ ] Builds one change. The crate builds one binary, `caissa`. `caissa serve` speaks the
      relay protocol of `relay/server.ts`, with its subprotocols, admission tokens, pings,
      limits, client addresses by `--client-ip-header`, and IPv6 /56 grouping. It takes every
      flag `relay/main.ts` takes, `--stats` included. Crane builds it. The module gains
      `services.caissa.server` and renames the `services.caissa.relay` options onto it with
      `mkRenamedOptionModule`.
- [ ] Result: one Rust binary that a NixOS host can run in place of the Bun relay.
- [ ] Unit: `CAISSA_RELAY_CMD="target/release/caissa serve" bun test ./relay` passes every test
      the Bun relay passes. The integration test and the Playwright run pass with the same
      command. A Rust test covers `clientOfAddress`'s cases.
- [ ] Live: the VM test runs `nix/relay-check.ts` against `caissa`, then again after a
      restart.
- [ ] Perf: measure on `main` first, then on this branch, both in the VM test. The metrics are
      the p50 time a 1 KB frame takes between two sockets over 1,000 frames, and the service's
      `MemoryCurrent` with 200 open rooms. It fails at a p50 slower than Bun's or more memory
      than Bun's.

## S3: oracle-1 runs `caissa` for the relay

- [ ] Waits for S2 and its release.
- [ ] Edits `flake.lock` and the caissa host module in `GustavoWidman/nix`.
- [ ] Builds one change. oracle-1 swaps the Bun relay for `caissa` with the same origins and
      limits.
- [ ] Result: friend games run through the Rust relay.
- [ ] Unit: `nix flake check` passes.
- [ ] Live: after the deploy, `/relay/health` answers 200. Two browsers on different networks
      play a friend game on caissa.r3dlust.com to a result. One of them drops its network for
      20 seconds partway and reconnects.
- [ ] Perf: `MemoryCurrent` of the relay service on oracle-1, read before the deploy and an hour
      after. It fails at more than the Bun relay used.

## S4: delete the Bun relay

- [ ] Waits for S3 deployed for a week of friend games with no relay errors in the journal.
- [ ] Edits `relay/`, `nix/package.nix`, `package.json`, `playwright.config.ts`,
      `src/lib/online/relay.integration.test.ts` and the readme.
- [ ] Builds one change. `relay/main.ts`, `relay/server.ts` and the `caissa-relay` package go.
      `relay/protocol.ts`, `relay/harness.ts` and the tests stay, and the harness's default
      command becomes the `caissa` binary. The `relay` script in `package.json` runs it.
- [ ] Result: one server.
- [ ] Unit: `bun test ./relay`, the integration test and the Playwright run pass against
      `caissa`. `bun run check` passes.
- [ ] Live: n/a, oracle-1 already runs `caissa`.
- [ ] Perf: n/a, nothing that runs changes.

## S5: sync in `caissa`

- [ ] Waits for S2.
- [ ] Edits `server/` and the nix module and VM test.
- [ ] Builds one change. The `/sync/v1` routes of the design, the SQLite schema with
      migrations, epochs, `--signup off|invite|open`, the limits, and the subcommands
      `invite create|list|revoke` and `restore`. Each write's `rev` is its base plus one. The
      module adds `services.caissa.server.sync.signup`, a state directory, and a static
      `caissa` user, so that `sudo -u caissa caissa invite create` works.
- [ ] Result: a server that stores and returns encrypted records, and creates accounts only as
      its mode allows.
- [ ] Unit: Rust tests for compare-and-set (two writers on one `rev`, one wins), paging by
      `seq`, a retried push, quotas, every signup mode, invite use counts and expiry, passkey
      blobs, and `restore` giving every account a new epoch.
- [ ] Live: the VM test creates an invite, creates an account with it, pushes from one client,
      pulls from a second, and restarts the service to check the data stays.
- [ ] Perf: no baseline exists, so the numbers are absolute. One account pushes 2,000 games and
      3,000 puzzle records, then a second client pulls them, in the VM. It fails above 5
      seconds for either step or above 64 MB of server memory.

## S6: the store tracks changes and merges

- [ ] Waits for nothing.
- [ ] Edits `src/lib/store/`, `src/lib/store/settings.svelte.ts`, a new
      `src/lib/sync/merge.ts`, and their tests.
- [ ] Builds one change:
  - IndexedDB version 5 adds a `sync` store. It holds each synced record's server `rev`, its
    local change number and the change number last pushed. It also holds the synced copy of
    the settings, the time each settings field last changed, set-aside records, and conflicts.
  - Every store write bumps the change number inside the store, so no caller can skip it.
  - A deletion keeps only the record's id, `deleted` and `updatedAt`.
  - `Settings` splits into the synced fields and the device's `sound` and `drawKey`.
  - The store announces each write on a `BroadcastChannel`. `SettingsState` reloads when the
    settings change from elsewhere, in this tab or another.
  - `merge.ts` holds one pure rule per record kind, as the design's tables say.
- [ ] Result: the store knows what changed since the last sync, with no sync running yet.
- [ ] Unit: one test per rule of the design. These include the reviewers' cases:
  - An assist turned on without a move on one side and a checkmate on the other gives an
    assisted, unrated game.
  - A resignation on one side and one more move on the other gives a conflict.
  - An erase after a solve on another device keeps the puzzle deleted.
  - Two devices that change the theme and the board at different times keep the later change
    to each.
  - Two assists changed on different devices both survive.
  - A write to the stored settings is not reverted by the next `settings.update()`.
  - A database upgraded from version 4 keeps every game, puzzle and setting.
- [ ] Live: on a build of this branch, play a game and solve a puzzle, then read the `sync`
      store in the browser and see both marked changed.
- [ ] Perf: the time `games.put` takes in the e2e game test, on `main` and on this branch. It
      fails at a p50 more than 2 ms slower.

## S7: the sync engine

- [ ] Waits for S5 and S6.
- [ ] Edits a new `src/lib/sync/` (keys, client and engine), `src/routes/+layout.svelte` for
      the triggers, `vite.config.ts` to proxy `/sync/v1`, and `playwright.config.ts` to start
      `caissa` with sync on.
- [ ] Builds one change. Key derivation, padding and record encryption with WebCrypto, beside
      the friend game crypto in `src/lib/online/crypto.ts`. A client for `/sync/v1`, and the
      loop of the design's "A sync" section under a Web Lock, epochs and set-aside records
      included. No screens. A test hook turns sync on with a given key.
- [ ] Result: two browsers that hold one key converge.
- [ ] Unit: the engine against an in-memory server. The tests cover these cases:
  - a crash after every step, followed by a rerun,
  - an edit during a push,
  - a lost push response,
  - a record from a newer schema, read once the app updates,
  - a blob that fails to decrypt,
  - an older `rev` served after a newer one,
  - a server restored from a backup, with a new epoch, which ends with every device holding
    every record,
  - an account restored from one device while another holds records it lacks,
  - a device that erased its data before it first linked, which deletes nothing on the
    account.
- [ ] Live: Playwright runs two browser contexts with one key against a local `caissa`. Each
      plays a game while the other is offline. Both come back online and show both games.
- [ ] Perf: the app's launch to first board, on `main` and on this branch, with sync on and
      2,000 games to pull. It fails when launch is more than 5% slower or the pull takes over
      10 seconds.

## S8: account screens

- [ ] Waits for S7.
- [ ] Edits `src/routes/settings/`, a new `src/routes/account/`, and the `Permissions-Policy`
      header in `nix/module.nix`, which sets `camera=(self)`.
- [ ] Builds one change. **Settings › Account** covers these:
  - turning sync on, with an invite code in `invite` mode,
  - linking a device by QR code, link or key, and scanning a code with the camera,
  - adding and using a passkey,
  - the sync state, storage used, and records set aside,
  - signing out and deleting the account,
  - **Erase all data**, which asks whether to erase this device only or every device.
- [ ] Result: a player links a phone and a desktop with no developer tools.
- [ ] Unit: component tests for each state of the account screen, including a server with sync
      `off`. A VM test checks that the site's `Permissions-Policy` allows the camera for its own
      origin.
- [ ] Live: the operator runs this check, because passkeys need real devices.
  1. On the iPhone home screen app, scan the desktop's code from inside caissa. Both devices
     show the same games.
  2. Add a passkey on the iPhone and sign in with it in Safari on the Mac.
- [ ] Perf: the JavaScript the settings page loads, on `main` and on this branch. It fails when
      the QR decoder loads before the player taps **Scan a code**.

## S9: conflict screen

- [ ] Waits for S8.
- [ ] Edits a new `src/routes/account/conflicts/` and the account section.
- [ ] Builds one change. A screen lists each conflicting game with both versions' positions,
      move counts, results and times. **Keep this device's** and **Keep the cloud's** write the
      winner, with the record of help joined from both, and push it.
- [ ] Result: a player resolves a split game in two taps.
- [ ] Unit: choosing either side writes that version and clears the conflict.
- [ ] Live: Playwright makes two offline browser contexts play different moves in one game,
      brings both online, and resolves the conflict from each side in turn.
- [ ] Perf: n/a. The screen renders a handful of records.

## S10: oracle-1 turns sync on

- [ ] Waits for S5 and S9, released.
- [ ] Edits `flake.lock` and the caissa host module in `GustavoWidman/nix`.
- [ ] Builds one change. `services.caissa.server.sync.signup = "invite"` on oracle-1, with
      `/sync/v1/*` proxied to the server.
- [ ] Result: invited players sync on caissa.r3dlust.com.
- [ ] Unit: `nix flake check` passes.
- [ ] Live: create an invite on oracle-1, then turn sync on with it on the operator's phone.
      Link the desktop, then play on both while offline and online.
- [ ] Perf: the server's `MemoryCurrent` and the database size after the operator's devices
      have synced. Both are recorded as the first baseline.

## Unproven

- PRF on the operator's own devices and password managers. S8's live check settles it.
- The camera in a home screen app on the operator's iOS version. S8's live check settles it.
- Recovery from a lost server. oracle-1 has no backups yet, so restoring from a device is the
  only path until it does. S7's tests cover the path, and no live check does.
