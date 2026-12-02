# caissa

a chess site that lives on your device, the coach included.

caissa plays bots, reviews games and runs an analysis board, all inside the browser. stockfish
19 runs as webassembly in web workers, every game is kept in the browser's indexeddb, and a
service worker keeps the whole thing working with no network at all. the build is a folder of
static files. the one server is a small relay, needed only to play a friend on another device.

named after caïssa, the goddess of chess from william jones' 1763 poem. she never needed a
subscription either.

## why

chess.com does all of this well, but its game reviews come in a daily ration, its coach wants a
paid account, and none of it works on a plane. stockfish fits in 1.8 MB of webassembly and runs
fine on a phone, so the review, the coach and the bots can all run on the device that is
already holding the game.

## bots

fourteen bots, from pip at 250 to caissa at 3200. every bot but the top one asks stockfish for
several lines at a fixed node budget, then picks among them with a softmax whose temperature
falls as the rating rises. the weak ones also play "hope chess": they judge a move by what they
could do next if you passed, so a hanging piece costs them nothing and a capture looks great.
they miss mates, follow the opening book for a few moves, and take longer to think when several
moves are close. caissa itself is the engine at full strength.

the ratings are estimates. `bun scripts/calibrate.ts --write` plays the bots against each other
and against stockfish's own strength limit, then writes the ladder to
[`docs/calibration.md`](docs/calibration.md). the latest run put every bot's estimate within 130
points of its listed rating, from 30-game matches whose intervals often span 300 points, so the
ladder is in the right order and the numbers are rough.

## aids

a game starts with the aids you pick, and you can switch any of them during the game:

- **eval bar** streams the engine's score for the position on screen.
- **move badges** label every move, from brilliant to blunder, with the move's squares tinted
  in the badge colour.
- **undefended pieces** get a small amber badge in their corner, and a red one when something
  is also attacking them.
- **pinned pieces** get a blue pin badge.
- **checkable king** gets a red plus when the other side has a check available.
- **trapped pieces** get a violet lock when they are attacked at a loss and every square they
  can reach loses them too.
- **coach**, **hints** and **takebacks** do what they say.

the aids only ever draw badges. arrows are for planning: right-drag one, or tap two squares in
draw mode on a phone, and a right-click tints a square. knight moves bend into an l instead of
cutting a diagonal, since that is how the knight gets there.

a game counts toward your rating only when every aid stayed off for the whole game. the game
keeps a record of every aid that was ever on, so switching the eval bar on for one move is
enough to make it a friendly game.

## the coach

the coach judges your move while the bot is still thinking, and holds the bot's reply for up to
1.5 s while it does. a blunder or a miss pauses the game with a note that names the piece, the
square and the better move, plus arrows for both. you can try again or play on. a mistake gets
the same note while the bot answers. at the game's depth of 12, one move in ten lands 0.05
points or more from where a depth-20 search puts it, enough to push an inaccuracy over the
mistake line. no blunder changed class that way, so blunders and misses are the ones worth
stopping for. a best or brilliant move gets a word of praise, and when the bot blunders, the
coach tells you there is something to find.

`bun --conditions=browser scripts/coach-check.ts` replays seven games through the real game
session and engine and compares every live verdict with a depth-20 one.

every judgement goes through `judgeMove` in [`src/lib/review/judge.ts`](src/lib/review/judge.ts),
which turns engine scores into expected points and reads the class off one threshold table:
the engine's own move or under 0.005 points lost is best, under 0.02 excellent, under 0.05
good, under 0.10 an inaccuracy, under 0.20 a mistake, and anything above that a blunder. brilliant, great, miss, book and forced have their
own rules in the same file.

## review and analysis

opening a finished game in review analyses every position on a pool of engines: four on a
desktop, two on a phone, one thread each. a depth-10 pass fills the summary in about half a
second, then a depth-18 pass replaces it move by move. a 44-move game takes about 20 s on a
desktop, and longer on a phone, which runs two engines instead of four. the result is cached, so opening the same review again starts no engine at all.

the review shows accuracy for both sides, every move's badge, an eval graph and the coach's
note on each move. retry puts you back before any of your mistakes and judges your second
attempt. the analysis board takes a pgn or a fen, keeps variations as a tree, and runs up to
three engine lines on whatever position you select.

## your data

everything lives in one indexeddb database called `caissa`: games, settings and cached
analyses. every game carries a random id and an `updatedAt` stamp, and deleting a game leaves
a tombstone instead of removing the record. that is what a sync between devices needs to merge
two copies record by record, newest wins, and it is also what settings → export and import do
today with a json file.

your rating is never stored. it is a glicko-2 replay over your rated games, starting at 1500,
recomputed whenever a page needs it, so there is nothing to merge.

## offline

the service worker precaches the build, the engine and the piece sets when you first open the
site. after that every page loads from the cache, online or not. a new version installs in the
background and takes over the next time you open caissa, never in the middle of a game.

## playing a friend

one player makes a link, `https://<host>/p/<room>#<key>`, and sends it. the key is 32 random
bytes. the relay token is hkdf of the key with the info `relay token`, and the room is the first
16 bytes of the token's sha-256. the key sits in the fragment, which a browser never sends to a
server, so the relay only ever learns the room, and a room doesn't give the token back.

both browsers open a websocket to `/relay/<room>` and ask for two subprotocols, `caissa.v1` and
`t.<token>`. the token rides in the `Sec-WebSocket-Protocol` header rather than the url, so it
stays out of access logs. the relay, in [`relay/`](relay), hashes the token, admits the socket
only to the room the hash names, and echoes `caissa.v1`. nobody without the key can join a room
or take the place of a socket in it, and nobody has to be first to claim one. it holds two
sockets per room and forwards each binary frame to the other socket untouched. it writes only
small json text frames of its own: who is in the room, and a ping every 25 s, since cloudflare
cuts a websocket that carries nothing for 100 s. it refuses origins outside its allow-list,
frames over 8 KB, sockets that send more than about 20 messages a second, more than 16 sockets
from one client, and new rooms past 2000. a client is an ipv4 address or an ipv6 /64, and it
takes its place in that count the moment its request arrives, before the upgrade. it closes a
socket that stops reading with 128 KB queued, a room that forwarded nothing for two hours, and a
room nobody joined within ten minutes. a socket that has missed two pings gives its place to a
newcomer, who holds the token like everyone in that room, so a phone that switched networks
gets straight back in. it never logs a frame.

every frame is sealed with aes-256-gcm before it leaves the browser. each direction has its own
key, derived with hkdf from the link's key, the room, the sender's role and a random epoch that
every page load picks anew, and a counter is the nonce. a frame that fails authentication,
comes back the wrong way or repeats a counter is dropped. each page load is also a run with a
random id, and delivers only frames addressed to it, which the other side can write only once it
has heard from that run, so frames recorded before a reload are never played to the new page.
the relay sees addresses, sizes and timing, and nothing else.

over the relay, the two browsers negotiate a webrtc datachannel, with
`stun:stun.cloudflare.com:3478` to find their public addresses. when a direct path opens, the
messages move to it, still sealed the same way. when it does not, as between two phones on
strict carrier nat, the game stays on the relay. there is no turn server, because the relay
already does that job. every message carries a sequence number and stays queued until the
other side acknowledges it, so a dropped socket, a reconnect or a switch between paths loses
nothing and repeats nothing.

before the first move both players agree on the terms: sides, the clock, and each player's
aids, which can differ. either side can change anything, the other player's aids included, and
nothing changes until the other side accepts. ready names a revision of the terms, and when both
sides are ready on the same one, the terms lock for the game and its rematches. a random side is
decided by both players' secrets, each committed to before either is revealed. each device runs
only its own player's aids.

a game is a log that the host, whoever made the link, keeps. every move, offer, answer,
takeback, resignation, abort, claim and rematch is an entry in it, numbered and marked with its
author. the host appends its own acts as it makes them and the guest's as they arrive, writes
the log down, and only then sends the entry on. both devices make the game they show and save,
moves, clocks, takebacks and result, from that log and nothing else, so two honest devices
always save the same game. when acts cross (both resign, a draw is accepted as the other side
resigns, a claim meets a move) whichever the log holds first wins, and since there is only the
one log, both devices agree on the order. the guest shows its own move at once and rolls it
back if the log puts something else first. an offer stands until it is answered or the side it
was made to moves, and an answer names the entry it answers. the next game starts only once
both sides have the end of the last one. a reload loses nothing: both sides keep the log, and
the guest keeps what it hasn't heard back about, asks the host for what it missed, and sends
the rest again, which the host takes once.

each side times its own moves and reports its time left with each one. clocks keep running
while someone is away. a player may claim the game when the other clock has run 2 s past zero,
or when the other side has been gone for a whole minute of its own turn.

the host checks every proposal against the log and its own device: a legal move on the guest's
turn, made at the point the game is at, with no more time left than the clock allows and than
the host saw pass while the two could hear each other, give or take 2 s, which the host cuts it
to; an answer only to an offer that still stands; a claim on the host's time only once its own
clock reads zero, and abandonment only when its own link was down, or its page closed, for a
minute of its turn. a proposal that fails is refused, the guest's screen rolls back, and the
game goes on.

the guest checks every entry. its own acts must be ones it sent, with its time cut by no more
than the round trip took. the host's moves must be legal, on the host's turn, with no more time
left than the guest saw the turn leave. an ending must follow from the board, from the host's
own resignation, abort or flag, from a draw the guest offered or accepted, or from a claim
against the guest that its own clock or absence bears out: its clock really at zero on that
turn, its link really down or its page really closed for a minute of it. sitting there thinking
is not abandoning, and the other side's absence never counts as yours. an entry that fails ends
the game as an error on the guest's device, which tells the host with a dispute, and the host
voids the game as it stood before that entry, if the game is still going or the entry was the
host's own claim that ended it.

so a modified app gets nothing it couldn't get by playing. it can't move for you, end a game in
its favour, draw one you didn't offer to draw, rewrite one that is over, or start the next one
in your name. what it can do is shave about 2 s a move off its own clock, refuse every claim
against it if it is the host, which leaves the game hanging rather than lost, and, as the guest,
void a game still in progress. the game is saved like any other, with the friend's name,
unrated. friendship is its own reward.

## running it

```bash
# a dev server on http://localhost:5173
bun install
bun run dev

# the static site, in build/
bun run build

# or the same thing through nix, in result/
nix build

# the relay, for pages served from the dev server
bun run relay
```

any static host serves the build. it needs one rule: unknown paths answer with `index.html`, so
that a link to `/review/<id>` reaches the app. games against a friend also need the relay at
`/relay/*` on the same host, with websocket upgrades passed through. on nixos,
`services.caissa.relay.enable` runs it as a hardened systemd service and routes `/relay/*` to it
on the site's upstreamer virtual host, which needs an upstreamer with websocket upgrade support.
the relay counts sockets by the `X-Real-IP` that upstreamer writes from the visitor's address.
behind cloudflare, the host sets upstreamer's `trustedProxies` to cloudflare's ranges and
`CF-Connecting-IP`; otherwise every visitor looks like a handful of cloudflare edges,
and 16 sockets go a lot less far.

## sharp edges

- **your games live in one browser.** clearing the site's data erases them, and a second device
  starts empty. export from settings now and then.
- **a timed game's clock keeps running while the page is closed.** leave in the middle of your
  turn in a 5-minute game and you may come back to a loss on time. a game paused by the coach
  stays paused.
- **five of the six piece sets are cc by-nc-sa.** they are fine for a personal, free site. a
  commercial one would have to swap them for the classic set.
- **the bots' ratings come from engine games, not people.** expect them to be off by a class or
  so against humans.
- **the first visit needs a network.** everything after that doesn't.
- **two strict nats stay on the relay.** without a turn server, a game between two phones on
  carrier nat never goes direct. the relay forwards a few hundred bytes a move, so it hardly
  matters.
- **a friend's clock is on their honour.** each side reports its own time, and a modified app
  could lie about it, within what the clock allows and about two seconds a move past what your
  device saw. play friends.
- **a friend can void a game.** a modified guest app can dispute the host's last move, or the
  host's cut of its own time, and turn a game still in progress into an error. it can't win or
  draw one that way, and a game that is over stays over.
- **one-way delays can't be measured.** the time checks assume the network carries a move each
  way within about 2 s of the other. a socket that dies without saying so can hold a move longer
  than that, and an honest guest then disputes the game rather than lose time it never had.

## file structure

```text
.
├── .github/
│   ├── workflows/       # the pull request checks and the release
│   └── scripts/         # the release's tagging and cache publishing
├── flake.nix            # the dev shell, the site and relay packages, and their checks
├── nix/                 # the packages, the dev shell, the nixos module and its vm test
├── relay/               # the websocket relay that pairs two players' browsers
├── docs/calibration.md  # the bot ladder, written by scripts/calibrate.ts
├── scripts/
│   ├── vendor.ts        # copies the engine out of node_modules before every build
│   ├── openings.ts      # builds the opening book from lichess's cc0 dataset
│   ├── pieces.ts        # fetches piece sets
│   ├── calibrate.ts     # bot matches and the rating fit
│   ├── lint-style.ts    # no gradients, no raw colours, no big corners, hover only with a mouse
│   └── icons.ts         # renders the app icons
├── src/
│   ├── lib/
│   │   ├── chess/       # rules helpers, exchange maths, overlays, motifs, openings, pgn
│   │   ├── engine/      # the uci client, workers, pools and the cached analyser
│   │   ├── bots/        # the roster, the styles and the move picker
│   │   ├── review/      # expected points, move classes, accuracy, game review
│   │   ├── coach/       # notes and hints, written from the motifs
│   │   ├── game/        # the game's phases as a reducer, and the session that runs them
│   │   ├── online/      # links, encryption, the relay and direct paths, the lobby, the match
│   │   ├── analysis/    # the review runner, the move tree, the eval graph
│   │   ├── store/       # indexeddb, import and export, the derived rating
│   │   ├── board/       # the chessground board, themes, pieces, marks
│   │   ├── sound/       # synthesized move sounds
│   │   └── ui/          # the component kit
│   ├── routes/          # home, play, review, analysis, games, settings
│   └── service-worker/  # precache and offline navigation
├── static/pieces/       # the piece sets and their licenses
└── tests/               # end-to-end tests on a phone and a desktop
```

## hacking on it

```bash
nix develop          # bun and node

bun run check        # svelte-check
bun run lint         # prettier and the style lint
bun run test         # the unit tests, with the real engine under node, and the relay's tests

# the end-to-end tests on a fresh build, on webkit at phone size and chromium at desktop size
PORT=4391 bunx playwright test

# regenerate .bun.nix after changing dependencies
nix develop -c lock
```

every pull request runs `nix flake check`, which type checks, lints, runs the unit tests, builds
the site and the relay, and boots the relay's nixos module in a vm. a pull request also has to raise the version in `package.json` unless it is
labeled `no-release`.

a push to main with a version that has no release yet builds the site for each system, pushes it
to cache.r3dlust.com pinned as `caissa-<system>`, then tags `v<version>` and publishes a github
release listing the commits since the last one.

---

the bots have feelings, sort of. pip will tell you you're really good even when you aren't.
