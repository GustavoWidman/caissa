# caissa

a chess site that lives on your device, the coach included.

caissa plays bots, reviews games and runs an analysis board, all inside the browser. stockfish
19 runs as webassembly in web workers, every game is kept in the browser's indexeddb, and a
service worker keeps the whole thing working with no network at all. there is no server: the
build is a folder of static files.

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

## running it

```bash
# a dev server on http://localhost:5173
bun install
bun run dev

# the static site, in build/
bun run build

# or the same thing through nix, in result/
nix build
```

any static host serves the build. it needs one rule: unknown paths answer with `index.html`, so
that a link to `/review/<id>` reaches the app.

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

## file structure

```text
.
├── .github/
│   ├── workflows/       # the pull request checks and the release
│   └── scripts/         # the release's tagging and cache publishing
├── flake.nix            # the dev shell, the static site package and its checks
├── nix/                 # the package and the dev shell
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
bun run test         # the unit tests, with the real engine under node

# the end-to-end tests on a fresh build, on webkit at phone size and chromium at desktop size
PORT=4391 bunx playwright test

# regenerate .bun.nix after changing dependencies
nix develop -c lock
```

every pull request runs `nix flake check`, which type checks, lints, runs the unit tests and
builds the site. a pull request also has to raise the version in `package.json` unless it is
labeled `no-release`.

a push to main with a version that has no release yet builds the site for each system, pushes it
to cache.r3dlust.com pinned as `caissa-<system>`, then tags `v<version>` and publishes a github
release listing the commits since the last one.

---

the bots have feelings, sort of. pip will tell you you're really good even when you aren't.
