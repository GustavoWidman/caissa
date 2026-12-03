# Sync delivery plan

This plan builds [accounts and sync](sync.md) as ten pull requests. Eight land in
`GustavoWidman/caissa`, and two land in `GustavoWidman/nix` to change what oracle-1 runs. The
last pull request deletes this file.

## Landing order and dependencies

| PR  | Repository | Change                                                                | Waits for | Review before merge |
| --- | ---------- | --------------------------------------------------------------------- | --------- | ------------------- |
| S1  | caissa     | The relay test suite runs against any relay command                   |           |                     |
| S2  | caissa     | `caissa-server`: the relay in Rust, with its nix package and module   | S1        |                     |
| S3  | nix        | oracle-1 runs `caissa-server` for the relay                           | S2        |                     |
| S4  | caissa     | Delete the Bun relay                                                  | S3        |                     |
| S5  | caissa     | Sync routes, accounts, invites and passkey storage in `caissa-server` | S2        |                     |
| S6  | caissa     | Store: change tracking, settings split, merge rules, conflicts store  |           |                     |
| S7  | caissa     | Sync engine: keys, client, loop and triggers                          | S5, S6    |                     |
| S8  | caissa     | Account screens: turn on, link, scan, passkeys, sign out              | S7        | Yes                 |
| S9  | caissa     | Conflict screen                                                       | S8        | Yes                 |
| S10 | nix        | oracle-1 turns sync on in `invite` mode                               | S5, S9    |                     |

S1 and S6 branch from `main` and can run at the same time. S5 can run beside S3 and S4. Each
pull request touches only the files its section names.

## S1: the relay suite runs against any relay command

- [ ] Waits for nothing.
- [ ] Edits `relay/server.test.ts` and a new `relay/harness.ts`.
- [ ] Builds one change. The suite starts its relay through `harness.ts`. By default the
      harness calls `startRelay` in process. With `CAISSA_RELAY_CMD` set, it runs that command
      with the suite's limits as flags, waits for `/relay/health`, and stops the process after
      each test.
- [ ] Result: `bun test relay` passes with and without `CAISSA_RELAY_CMD="bun relay/main.ts"`.
- [ ] Unit: the suite passes both ways, with the same test count.
- [ ] Live: n/a, nothing deployed changes.
- [ ] Perf: n/a, test code only. Carries `no-release`.

## S2: `caissa-server` runs the relay

- [ ] Waits for S1.
- [ ] Edits a new `server/` crate, `flake.nix`, `nix/package.nix`, `nix/module.nix`,
      `nix/test.nix` and `package.json` (version).
- [ ] Builds one change. `caissa-server serve` speaks the relay protocol of `relay/server.ts`:
      subprotocols, admission tokens, pings, limits, client addresses by `--client-ip-header`
      and IPv6 /56. It takes every flag `relay/main.ts` takes, plus the limits the suite sets.
      Crane builds it. The module gains `services.caissa.server` and renames
      `services.caissa.relay` options onto it with `mkRenamedOptionModule`.
- [ ] Result: one Rust binary that a NixOS host can run in place of the Bun relay.
- [ ] Unit: `CAISSA_RELAY_CMD="target/release/caissa-server serve" bun test relay` passes every
      test the Bun relay passes. `src/lib/online/relay.integration.test.ts` passes against it.
- [ ] Live: the VM test runs `nix/relay-check.ts` against `caissa-server`, then again after a
      restart.
- [ ] Perf: measure on `main` first, then on this branch, both in the VM test. The metric is the
      p50 time a 1 KB frame takes between two sockets over 1,000 frames, and the service's
      `MemoryCurrent` with 200 open rooms. It fails at a p50 slower than Bun's or more memory
      than Bun's.

## S3: oracle-1 runs `caissa-server` for the relay

- [ ] Waits for S2 and its release.
- [ ] Edits `flake.lock` and the caissa host module in `GustavoWidman/nix`.
- [ ] Builds one change. oracle-1 swaps the Bun relay for `caissa-server` with the same origins
      and limits.
- [ ] Result: friend games run through the Rust relay.
- [ ] Unit: `nix flake check` passes.
- [ ] Live: after the deploy, `/relay/health` answers 200. Two browsers on different networks
      play a friend game on caissa.r3dlust.com to a result, and one of them drops its network
      for 20 seconds partway and reconnects.
- [ ] Perf: `MemoryCurrent` of the relay service on oracle-1, read before the deploy and an hour
      after. It fails at more than the Bun relay used.

## S4: delete the Bun relay

- [ ] Waits for S3 deployed for a week of friend games with no relay errors in the journal.
- [ ] Edits `relay/`, `nix/package.nix`, `package.json` scripts and the readme.
- [ ] Builds one change. The relay's TypeScript and its `caissa-relay` package go. The suite
      runs only against `caissa-server`.
- [ ] Result: one server.
- [ ] Unit: the suite passes against `caissa-server`. `bun run check` passes.
- [ ] Live: n/a, oracle-1 already runs `caissa-server`.
- [ ] Perf: n/a, nothing that runs changes.

## S5: sync in `caissa-server`

- [ ] Waits for S2.
- [ ] Edits `server/` and the nix module and VM test.
- [ ] Builds one change. The `/sync/v1` routes of the design, the SQLite schema with
      migrations, `--signup off|invite|open`, the `invite create|list|revoke` subcommands, and
      the limits. The module adds `services.caissa.server.sync.signup`, a state directory, and
      a static `caissa` user so `sudo -u caissa caissa-server invite create` works.
- [ ] Result: a server that stores and returns encrypted records, and creates accounts only as
      its mode allows.
- [ ] Unit: Rust tests for compare-and-set (two writers on one rev, one wins), paging by `seq`,
      a retried push, quotas, every signup mode, invite use counts and expiry, and passkey blobs.
- [ ] Live: the VM test creates an invite, creates an account with it, pushes from one client,
      pulls from a second, and restarts the service to check the data stays.
- [ ] Perf: no baseline exists, so the numbers are absolute. One account pushes 2,000 games and
      3,000 puzzle records, then a second client pulls them, in the VM. It fails above 5 seconds
      for either step or above 64 MB of server memory.

## S6: the store tracks changes and merges

- [ ] Waits for nothing.
- [ ] Edits `src/lib/store/`, a new `src/lib/sync/merge.ts`, and their tests.
- [ ] Builds one change. IndexedDB version 5 adds a `sync` store. It holds each synced record's
      server `rev`, its local change number and the change number last pushed, the synced copy
      of the settings, and saved conflicts. Every store write bumps the change number, inside
      the store, so no caller can skip it. `Settings` splits into the synced fields and the
      device's `sound` and `drawKey`. `merge.ts` holds one rule per record kind, as pure
      functions.
- [ ] Result: the store knows what changed since the last sync, with no sync running yet.
- [ ] Unit: every row of the design's table as a test of `merge.ts`, including a deletion
      against a change, and moves that extend against moves that diverge. A database upgraded
      from version 4 keeps every game, puzzle and setting.
- [ ] Live: on a build of this branch, play a game and solve a puzzle, then read the `sync`
      store in the browser and see both marked changed.
- [ ] Perf: the time `games.put` takes in the e2e game test, on `main` and on this branch. It
      fails at a p50 more than 2 ms slower.

## S7: the sync engine

- [ ] Waits for S5 and S6.
- [ ] Edits a new `src/lib/sync/` (keys, client, engine), `src/routes/+layout.svelte` for the
      triggers, and a Playwright config that starts `caissa-server`.
- [ ] Builds one change. Key derivation and record encryption with WebCrypto, beside the friend
      game crypto in `src/lib/online/crypto.ts`. A client for `/sync/v1`, and the loop of the
      design's "A sync" section under a Web Lock. No screens. A test hook turns sync on with a
      given key.
- [ ] Result: two browsers that hold one key converge.
- [ ] Unit: the engine against an in-memory server. The tests cover a crash after every step
      followed by a rerun, an edit during a push, a lost push response, and a record with a
      newer schema.
- [ ] Live: Playwright runs two browser contexts with one key against a local `caissa-server`.
      Each plays a game while the other is offline. Both come back online and show both games.
- [ ] Perf: the app's launch to first board, on `main` and on this branch, with sync on and
      2,000 games to pull. It fails when launch is more than 5% slower or the pull takes over
      10 seconds.

## S8: account screens

- [ ] Waits for S7.
- [ ] Edits `src/routes/settings/` and a new `src/routes/sync/`.
- [ ] Builds one change. **Settings › Account** covers turning sync on (with an invite code in
      `invite` mode), linking a device by QR code, link or key, scanning a code with the
      camera, adding and using a passkey, the sync state and storage used, signing out, and
      deleting the account. **Erase all data** asks whether to erase this device only, which
      signs it out first, or every device.
- [ ] Result: a player links a phone and a desktop with no developer tools.
- [ ] Unit: component tests for each state of the account screen, including a server with sync
      `off`.
- [ ] Live: on the iPhone home screen app, scan the desktop's code from inside caissa, and both
      devices show the same games. Then add a passkey on the iPhone and sign in with it in
      Safari on the Mac. The operator runs this check, because passkeys need real devices.
- [ ] Perf: the JavaScript the settings page loads, on `main` and on this branch. It fails when
      the QR decoder loads before the player taps **Scan a code**.

## S9: conflict screen

- [ ] Waits for S8.
- [ ] Edits a new `src/routes/sync/conflicts/` and the account section.
- [ ] Builds one change. A screen that lists each game whose moves diverged, with both
      versions' positions, move counts and times. **Keep this device's** or **Keep the
      cloud's** writes the winner and pushes it.
- [ ] Result: a player resolves a split game in two taps.
- [ ] Unit: choosing either side writes that version and clears the conflict.
- [ ] Live: Playwright makes two offline browser contexts play different moves in one game,
      brings both online, and resolves the conflict from each side in turn.
- [ ] Perf: n/a. The screen renders a handful of records.

## S10: oracle-1 turns sync on

- [ ] Waits for S5 and S9, released.
- [ ] Edits `flake.lock` and the caissa host module in `GustavoWidman/nix`.
- [ ] Builds one change. `services.caissa.server.sync.signup = "invite"` on oracle-1, with
      `/sync/*` proxied to the server.
- [ ] Result: invited players sync on caissa.r3dlust.com.
- [ ] Unit: `nix flake check` passes.
- [ ] Live: create an invite on oracle-1, then turn sync on with it on the operator's phone.
      Link the desktop, then play on both while offline and online.
- [ ] Perf: the server's `MemoryCurrent` and the database size after the operator's devices
      have synced. Both are recorded as the first baseline.

## Unproven

- PRF on the operator's own devices and password managers. S8's live check settles it.
- The camera in a home screen app on the operator's iOS version. S8's live check settles it.
- Restoring an account the server lost. oracle-1 has no backups yet, so this path is the only
  recovery until it does.
