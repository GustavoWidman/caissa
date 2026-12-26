# caissa

a chess site that lives on your device, the coach included.

caissa plays bots, reviews games, deals puzzles and runs an analysis board, all inside the
browser. stockfish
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

forty-nine bots, from pip at 250 to caissa at 3200. they come in eight rating bands of six, and
the six in a band each have a different personality: attacker, defender, trickster, gambiteer,
tactician, grinder, materialist, bookworm or wildcard. caissa sits on top, alone, as the engine at
full strength.

the bots listed from 600 to 2600 play with [maia 3](https://github.com/CSSLab/maia3), a network
trained on lichess games to predict the move a player of a given rating makes. it reads the last
eight positions and both ratings, and returns a probability for every legal move. the bot samples
from those probabilities, so its mistakes are the ones people at its rating make, not the ones a
weakened engine makes. the small model plays below its rating input from about 1300 up, so the
stronger of these bots sharpen its probabilities and add the engine's value of each of its six
likeliest moves: they still play moves people play, just the better ones. the model is 5 million parameters, 10.8 MB with its weights in float16,
and runs on onnxruntime's webassembly build in a web worker in about 15 ms a move on a laptop.
it downloads the first time you play one of these bots, not before, and stays for offline play.

the rest, the beginners below 600 and the masters above 2600, ask stockfish for several lines at
a fixed node budget, then pick among them with a softmax whose temperature falls as the rating
rises. the weak ones also play "hope chess": they judge a move by what they could do next if you
passed, so a hanging piece costs them nothing and a capture looks great. they miss mates, follow
the opening book for a few moves, and take longer to think when several moves are close. caissa
is stockfish at full strength, and stockfish also does all the judging: the coach, the review,
the eval bar.

`bun scripts/humanness-check.ts` measures the difference. on 400 positions per band from
november 2026 lichess games, past the opening and after maia's training data, a bot playing with
maia picked the move the human played 36 to 58% of the time, against 20 to 42% for the same bot
picking among stockfish's lines. the gap is widest at club level: 50% against 27% for players
rated 1400 to 1700.

the personality bends the pick without touching the moves on offer. each move is read for what
it does on the board, with no search: does it aim at the king, sacrifice on it, trade evenly, win
material by a plain count, threaten a loose piece, castle, look odd, or offer a pawn early. each
personality adds log-odds for the things it likes. on maia's probabilities they apply as they
are; on stockfish's lines they are scaled by the bot's temperature, so a strong bot only leans
among moves that are about as good. the attacker forgives part of what a sacrifice on the king
costs. the trickster runs one short search on the capture you'd reach for first after each of its
three best candidates, and likes the moves where that capture loses; once it is clearly lost it
likes them a lot more. gambiteers, bookworms and wildcards steer harder toward their opening
lines, and the leanings apply to book moves too, so a gambiteer offers the pawn and a materialist
takes it. the extra engine work is bounded: a maia bot rates its six likeliest moves with one
search, of 2,000 nodes or the node budget of its rating, and a trickster probes three more at
2,000 each.

`bun scripts/personalities-check.ts` shows the personalities are real: it plays every bot through
a fixed set of positions and openings and prints how often each one aims at the king, sacrifices,
trades, grabs material, sets traps, offers gambits, castles early and stays in the book.

the bots also talk. besides a greeting and a line for the result, each has a line or two for
your blunder, its own blunder, your brilliant or great move, its own check, and the game tipping
into winning or losing big. it says them in the bubble over its name, at most once every six
plies, and only about what the game already knows: blunders and brilliant moves need the coach
or the annotations to have judged the move, so with every aid off a bot only calls its checks.

the ratings are estimates. `bun scripts/calibrate.ts --write` plays the bots against each other
and against stockfish's own strength limit, then writes the ladder to
[`docs/calibration.md`](docs/calibration.md). the latest run, about 24 games a match, put the
listed rating of 46 of the 49 bots inside the 95% interval of its estimate. the misses: otto plays
nearer 790 than 600, because maia's lowest rating is 600 and a materialist that never hangs a
piece beats it; yuki plays nearer 1630 than 1500; and rustam tops out at 2990, where the node
budget does. the intervals are about ±80 points in the middle of the ladder and twice that at the
bottom, so neighbours within a band can swap places.

## aids

a game starts with the aids you pick, and you can switch any of them during the game:

- **eval bar** streams the engine's score for the position on screen.
- **move badges** label every move, from brilliant to blunder, with the move's squares tinted
  in the badge colour. a brilliant move gets a flourish once the pieces stop: the board flashes
  teal and the badge flies in from the middle. a bot waits for it before replying, on its own
  clock. "celebrate brilliant moves" in settings turns it off, and it stays off with animation
  off or reduced motion.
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

## puzzles

51,186 puzzles from the [lichess puzzle database](https://database.lichess.org/#puzzles), which
lichess gives away under cc0. `bun scripts/puzzles.ts` downloads the 300 mb database once into
`~/.cache/caissa` and picks from its 6.2 million puzzles the ones whose rating has settled and
that people liked. three tiers say how sure that is, the loosest a glicko deviation of 100 or
less, a popularity of 80 or more out of 100 and 100 plays, and each band takes from the
strictest tier first. each 100-point band from 400 to 2900 holds 2,000 puzzles, drawn by a hash
of their ids so the mix of themes stays the database's, after every theme gets up to 40 of its
own, so underpromotion still turns up near any rating. the last band, 2900 to 3000, has the
1,186 that qualify. every band is a shard of about 90 kb gzipped, 2.4 mb in all, and you
download the one or two near your rating, not the lot.

the opponent's move sets the puzzle up, and then it's yours. the solution's move is right, and
so is any mate, as on lichess, since nothing answers a mate. a wrong move, a hint or a look at the
solution fails the puzzle for the rating, and you can still retry it and play it to the end. a
hint shows the piece to move, then the move. the analysis board opens on the puzzle once its
result is in, since the engine gives the answer away. you can train one of lichess's themes, or
a healthy mix, as lichess calls it.

your puzzle rating is separate from your game rating and works the same way: a glicko-2 replay
from 1500 over your results, each puzzle a game against its own rating and deviation. the next
puzzle comes from within 25 points of it, a window that widens until an unplayed puzzle of your
theme fits.

## your data

everything lives in one indexeddb database called `caissa`: games, settings, the puzzles you've
played and cached analyses. every game carries a random id and an `updatedAt` stamp, and deleting
a game leaves a tombstone instead of removing the record. that is what a sync between devices
needs to merge two copies record by record, newest wins, and it is also what settings → export
and import do today with a json file. a puzzle's record is keyed by its lichess id, carries the
puzzle, how far into it you are and its result, and merges the same way. the one you're in the
middle of is still there after a reload.

your ratings are never stored. each is a glicko-2 replay, over your rated games or your puzzle
results, starting at 1500, recomputed whenever a page needs it, so there is nothing to merge.

## offline

the service worker precaches the build, the engine and the piece sets when you first open the
site. after that every page loads from the cache, online or not. maia and the puzzle shards are
too big to fetch for everyone, so each comes the first time you need it and stays in a cache that
outlives new versions. a new version installs in the
background and takes over the next time you open caissa, never in the middle of a game.

## playing a friend

one player makes a link, `https://<host>/p/<room>#<key>`, and sends it. the key is 32 random
bytes. the relay token is hkdf of the key with the info `relay token`, and the room is the first
16 bytes of the token's sha-256. the key sits in the fragment, which a browser never sends to a
server, so the relay only ever learns the room, and a room doesn't give the token back. the page
that opens the link takes the key out of the address bar at once and keeps it with the room in
indexeddb, beside the games, along with whatever the match needs to pick up after a reload. an
export leaves rooms out, keys and all. a room plays in one tab at a time: the tab showing it holds
the room's web lock, and another tab or window opened on it says so and waits until the first
lets go, rather than play the same side twice.

both browsers open a websocket to `/relay/<room>` and ask for two subprotocols, `caissa.v1` and
`t.<token>`. the token rides in the `Sec-WebSocket-Protocol` header rather than the url, so it
stays out of access logs. the relay, in [`relay/`](relay), hashes the token, admits the socket
only to the room the hash names, and echoes `caissa.v1`. nobody without the key can join a room
or take the place of a socket in it, and nobody has to be first to claim one. it holds two
sockets per room and forwards each binary frame to the other socket untouched. it writes only
small json text frames of its own: who is in the room, and a ping every 25 s, since cloudflare
cuts a websocket that carries nothing for 100 s. it refuses origins outside its allow-list,
frames over 8 KB, more than 16 sockets from one client, more than 8 rooms opened by one client,
and new rooms past 3000, which at 128 KB a socket is what its memory allows. a client is an ipv4
address or an ipv6 /56, and it takes its place in the socket count the moment its request
arrives, before the upgrade. nothing one socket does costs the other socket in its room its
place: a frame past about 20 a second, or one for a socket that has 128 KB queued and stopped
reading, is dropped, not forwarded, and the clients send it again later. only a socket that keeps
flooding far past the limit is closed, and that is its own. the relay also closes a room that
forwarded nothing for two hours, and a room nobody joined within ten minutes. a socket that has
missed two pings gives its place to a newcomer, who holds the token like everyone in that room,
so a phone that switched networks gets straight back in. it never logs a frame.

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
nothing and repeats nothing. frames leave at 16 a second at most, under the relay's limit, and a
frame waiting its turn is never queued twice, so a side asked for a lot at once falls behind for
a moment rather than off the relay.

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
the rest again, which the host takes once. the host answers those requests a couple of dozen
entries a message, at most once a second, and never twice with what that page already has, so
a guest that asks over and over gets what one that asks once does. nothing leaves a device until
what it kept before has been written down, though the screen shows a move at once. a page that
is open notes so every 10 s, and if the game's record didn't reach the store before the page
went, the kept log rebuilds it.

each side times its own moves and reports its time left with each one. clocks keep running
while someone is away. a player may claim the game when the other clock has run 2 s past zero,
or when the other side has been gone for a whole minute of its own turn. each side times a turn
of the other's from when it sent, or wrote down, the move that began it, so the other side's
clock carries the network's share of the turn too, and a report that leaves the other side more
than 6 s better off than that is not believed. 6 s is room for a socket that stalls for several
seconds without dropping, which phones do.

the host checks every proposal against the log and its own device: a legal move on the guest's
turn, made at the point the game is at, with no more time left than the clock allows and than
the host saw pass while the two could hear each other, give or take 6 s, which the host cuts it
to; an answer only to an offer that still stands; a claim on the host's time only once its own
clock reads zero, and abandonment only when its own page was closed, or killed, for a minute of
its turn. a socket that dropped with the page open is not abandonment. a proposal that fails is
refused, with the length of the host's log at the time, the guest's screen rolls back, and the
game goes on.

the guest checks every entry. its own acts must be ones it sent, with its time cut by no more
than the network's share of the turn, as the guest saw it. the host's moves must be legal, on
the host's turn, with no more time left than the guest saw the turn leave. an ending must follow
from the board, from the host's own resignation, abort or flag, from a draw the guest offered or
accepted, or from a claim against the guest that its own clock or page bears out: its clock
really at zero on that turn, counting a move it made that the host hadn't taken yet, or its page
really closed for a minute of it. sitting there thinking is not abandoning, and the other side's
absence never counts as yours. the guest checks every refusal too, once it has the log as far as
the host had it: an act the rules allowed there, or a claim the host's clock or page didn't bear
out, is disputed, and so is a proposal the host leaves unanswered for 30 s while both are here.

a dispute ends the game as an error on the guest's device and tells the host, which answers every
one. if the log's rules allow it, the host voids the game as it stood at the dispute: a dispute
of the last move of a timed game, of the host's claim or move that ended a game, or of a refusal
or a silence, while the guest hasn't acted on the log since. an act of the guest's in the log
after an entry means it saw that entry, whatever it says. otherwise the host overrules the
dispute, naming the length of its log, and the guest takes the overrule only once its own copy of
the log shows the rules refused the void. an entry no honest host sends, like a move the guest
never made, is never overruled. so two honest devices that disagree, which takes a stall past 6 s
or a claim of abandonment against a dropped socket, still save the same game, error or not.

so a modified app gets nothing it couldn't get by playing. it can't move for you, end a game in
its favour, draw one you didn't offer to draw, run your clock down while it sits on your move,
rewrite one that is over, or start the next one in your name. what it can do is listed under
sharp edges. the game is saved like any other, with the friend's name, unrated. friendship is
its own reward.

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

the dev and preview servers pass `/relay/*` on to the relay at `127.0.0.1:$RELAY_PORT`, 8790
unless set. `bun run test:e2e` starts its own relay at `$PORT + 2000`.

any static host serves the build. it needs one rule: unknown paths answer with `index.html`, so
that a link to `/review/<id>` or `/p/<room>` reaches the app. games against a friend also need the relay at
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
- **maia 3 is agpl-3.0.** the site is gpl-3.0-or-later, which may be combined with it, and its
  whole source, the model included, is public. settings links to it and to every license.
- **the bots' ratings come from engine games, not people.** expect them to be off by a class or
  so against humans.
- **the first visit needs a network.** everything after that doesn't, except the puzzles near
  a rating you haven't had yet, which download the first time you get there.
- **two strict nats stay on the relay.** without a turn server, a game between two phones on
  carrier nat never goes direct. the relay forwards a few hundred bytes a move, so it hardly
  matters.
- **a friend's clock is on their honour.** each side reports its own time, and a modified app
  can lie about it, within what the clock allows and up to 6 s a move past what your device saw,
  the room a stalled socket needs. a host can also take up to that off your move's time, but no
  more than the network's share of your turn as your device saw it. play friends.
- **a friend can turn a game into an error.** a modified guest app can dispute the last move of a
  timed game, the host's claim that ended a game, or the host's mate in a timed game, or make a
  claim of time or abandonment it isn't owed and dispute the host's refusal. a modified host can
  leave your moves unanswered, refuse them, or refuse your claims; each of those ends the game in
  error on your side, never in a loss. neither side can win or draw a game this way, cut one
  short, or touch one that is over beyond its last entry, and a modified app can save whatever it
  likes on its own device.
- **a dropped socket is no abandonment.** a claim of abandonment stands only against a page that
  was closed or killed for a minute of its turn. one that sat open through a minute without a
  network refuses the claim, and the game ends in error on both devices. a stall past 6 s can do
  the same to a move's time.
- **one-way delays can't be measured.** the time checks give the network 6 s a turn, there and
  back. a socket that holds a move longer without dropping turns an honest game into an error on
  both devices, which is better than a loss on time nobody earned.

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
│   ├── puzzles.ts       # picks the puzzle set from lichess's cc0 puzzle database
│   ├── pieces.ts        # fetches piece sets
│   ├── calibrate.ts     # bot matches and the rating fit
│   ├── personalities-check.ts # how each bot's personality shows in its moves
│   ├── humanness-check.ts # how often the bots play the move people played
│   ├── maia-export.py   # rebuilds static/maia/maia3-5m.onnx from the official checkpoint
│   ├── lint-style.ts    # gradients and colours only from tokens, small corners, hover only with a mouse
│   ├── display-font.ts  # fetches figtree, the display face
│   ├── ui-icons.ts      # writes the interface icons from phosphor
│   └── icons.ts         # renders the app icons
├── src/
│   ├── lib/
│   │   ├── chess/       # rules helpers, exchange maths, overlays, motifs, openings, pgn
│   │   ├── engine/      # the uci client, workers, pools and the cached analyser
│   │   ├── bots/        # the roster, personalities, move features, the move picker, the lines
│   │   ├── maia/        # maia 3's encoding, its web worker and its bun runner
│   │   ├── review/      # expected points, move classes, accuracy, game review
│   │   ├── coach/       # notes and hints, written from the motifs
│   │   ├── game/        # the game's phases as a reducer, and the session that runs them
│   │   ├── online/      # links, encryption, the relay and direct paths, the lobby, the match
│   │   ├── analysis/    # the review runner, the move tree, the eval graph
│   │   ├── store/       # indexeddb, import and export, the derived rating
│   │   ├── puzzles/     # the puzzle set's catalog, the trainer, its judge, picker and rating
│   │   ├── board/       # the chessground board, themes, pieces, marks
│   │   ├── sound/       # move and game sounds, synthesized with ruido
│   │   └── ui/          # the component kit
│   ├── routes/          # home, play, friend rooms, puzzles, review, analysis, games, settings
│   └── service-worker/  # precache and offline navigation
├── static/fonts/        # the display face and its license
├── static/pieces/       # the piece sets and their licenses
├── static/maia/         # the maia 3 model and its license
├── static/lichess-puzzles/ # the puzzle shards and their license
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

a push to main with a version that has no release yet builds the site for each system and the
server for each linux, pushes them to cache.r3dlust.com pinned as `caissa-<system>` and
`caissa-server-<system>`, then tags `v<version>` and publishes a github release listing the
commits since the last one. the `stable` branch moves to it last, so a host that follows
`github:GustavoWidman/caissa/stable` downloads both instead of building them.

---

the bots have feelings, sort of. pip will tell you you're really good even when you aren't.
