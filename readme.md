<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/site-dark.webp">
  <img src="docs/img/site-light.webp" width="880" alt="caissa on a desktop and on a phone. on the desktop a game against the bot diego is paused, and the coach says: mistake. black wins a knight for two pawns by force. on the phone, the review of morphy's opera game.">
</picture>

# caissa

a chess site that lives on your device, the coach included.

[![play it: caissa.r3dlust.com](https://img.shields.io/badge/play_it-caissa.r3dlust.com-1f8a55)](https://caissa.r3dlust.com)
[![release](https://img.shields.io/github/v/release/GustavoWidman/caissa?label=release&color=5d6675)](https://github.com/GustavoWidman/caissa/releases)
[![license: gpl-3.0](https://img.shields.io/badge/license-gpl--3.0-5d6675)](LICENSE)

</div>

play one of 49 bots, get told off by a coach while you do it, and have the whole game reviewed afterwards. there are 51,186 puzzles, an analysis board, and a link you can send to a friend to play them.

all the thinking happens in your browser. you don't need an account, there's nothing to pay for, and the reviews don't run out. open it once, and from then on it works on a plane.

named after caïssa, the goddess of chess from william jones' 1763 poem. she never needed a subscription either.

## why

chess.com does all of this well, but its game reviews come in a daily ration, its coach wants a paid account, and none of it works without a network.

stockfish fits in 1.8 MB of webassembly and runs fine on a phone. the device already holding the game can do the reviewing, the coaching and the losing on purpose, so here it does.

## the bots

<img src="docs/img/bots.webp" width="880" alt="the faces of the 49 bots, all of them chess pieces. the beginners are pawns, then come knights, bishops, rooks, queens and kings. caissa has the last row to herself.">

they go from pip, rated 250, who "knows how the pieces move. usually.", to caissa at 3200, which is stockfish with nothing held back.

a weakened engine is no fun to play. it's perfect for ten moves and then hands you its queen. so the bots from 600 to 2600 don't play like that. they run [maia 3](https://github.com/CSSLab/maia3), a network trained on lichess games to guess what a person of a given rating would play, and they make the mistakes that person would make.

you can measure that. take positions from real games, and see how often the bot picks the move the human picked:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/human-dark.svg">
  <img src="docs/img/human-light.svg" alt="how often a bot plays the move a person played in the same position, by the person's rating. 600–900: 36% with maia, 20% with a weakened stockfish. 1000–1300: 46% with maia, 26% with a weakened stockfish. 1400–1700: 50% with maia, 27% with a weakened stockfish. 1800–2000: 52% with maia, 32% with a weakened stockfish. 2100–2300: 55% with maia, 37% with a weakened stockfish. 2400–2700: 58% with maia, 42% with a weakened stockfish.">
</picture>

each bot also has a personality that bends which of those moves it likes. attackers aim at your king, gambiteers offer you a pawn early, materialists take whatever you leave out, and tricksters look for the capture you'd fall for. they talk a bit too, mostly when somebody blunders.

their ratings come from 2,255 games against each other and against stockfish's own strength limit. 46 of the 49 labels held up. [docs/bots.md](docs/bots.md) names the three that didn't, and explains how a bot picks a move.

## help while you play

you choose how much help you get, and you can change your mind in the middle of a game:

- **the coach** checks your move while the bot is still thinking. on a blunder it stops the game, says what you just gave away and offers you the move back.
- **the evaluation bar and move badges** score the position and grade every move, from brilliant to blunder.
- **warnings on the board** mark pieces that are undefended, pinned or trapped, and a king that can be checked.
- **hints and takebacks** do what they say.

a game only counts toward your rating if all of it stayed off from the first move to the last. switching the evaluation bar on for one move makes it a friendly game, and the game remembers.

## after the game

the review goes over every position twice, a quick pass to fill the summary and a deep one to correct it. a 35-move game takes about 20 seconds on a desktop, and longer on a phone. you get both players' accuracy, a badge and a note for every move that deserves one, and a second try at the ones you got wrong. it's saved, so opening it again costs nothing.

the analysis board takes a pgn, a fen or any of your games, and shows up to three lines from the engine as you move the pieces around.

[docs/judging.md](docs/judging.md) has what separates a mistake from a blunder.

## puzzles

they're from the [lichess puzzle database](https://database.lichess.org/#puzzles), which lichess gives away. a script picks the ones that enough people played and liked, 2,000 for every 100 points of rating from 400 to 2900, and as many as qualify above that.

you get puzzles near your own puzzle rating, mixed or from one theme. a wrong move, a hint or a peek at the solution fails the puzzle, but you can still play it to the end. [docs/puzzles.md](docs/puzzles.md) has the picking.

## playing a friend

you send a link and they open it. you agree on sides, clock and help (each of you can have a different amount), and play. nobody signs up for anything.

the two browsers find each other through a small server and then talk directly when the network lets them. every message is sealed with a key that sits after the `#` in the link, and browsers never send that part to a server, so the server passes along something it can't read.

there's no referee either. both devices check every move and every clock, and when they can't agree the game ends as an error, never as a loss. [docs/online.md](docs/online.md) goes through it, including what a friend with a modified app can still do. you can also pass one device back and forth, like people did.

## what leaves your device

nothing, until you play a friend or turn on sync:

```mermaid
flowchart TB
  a["<b>your device</b><br>the engine, the coach,<br>the bots and your games"]
  a -- "sealed" --> r["<b>the server</b><br>passes along and stores<br>what it can't read"]
  r --> f["<b>your friend</b>"]
  r --> o["<b>your other<br>devices</b>"]
```

games, puzzles and settings are kept in the browser. an account is optional, and it's only there to keep your devices in sync. it has no email and no password. it's one random key, which moves to another device through a qr code, a link or a passkey. on [caissa.r3dlust.com](https://caissa.r3dlust.com) you need an invite to make one.

records are encrypted before they leave, so the server sees how many you have, roughly how big they are and when they change. there's one exception, and the app asks you first: some password managers can't keep the key to themselves, and with those you can let the server hold it. [docs/sync.md](docs/sync.md) has all of it.

## offline

the first visit downloads everything, about 17 MB, and 15 of those are maia and the puzzles. after that caissa opens from the device, with a network or without one. install it from the browser's menu and it's an app.

a new version downloads in the background and waits for the next time you open caissa. it won't swap itself in halfway through a game.

## running it

```bash
bun install
bun run dev      # the site, on http://localhost:5173
bun run relay    # in another terminal, only to play a friend

bun run build    # the static site, in build/
nix build        # the same through nix, in result/
```

any static host can serve the build, and on nixos there's a module that also runs the server for friends and sync. [docs/hosting.md](docs/hosting.md) has both.

## sharp edges

- **without an account, your games live in one browser.** clearing the site's data erases them. export them from more → data now and then.
- **a clock keeps running while the page is closed.** leave a 5-minute game on your turn and you may come back to a loss on time. a game the coach paused stays paused.
- **the bots' ratings come from games between engines.** against people, expect them to be off by a class or so.
- **five of the six piece sets are cc by-nc-sa.** that's fine for a free, personal site. a commercial one has to stick to the classic set.
- **the site is gpl-3.0-or-later and maia is agpl-3.0.** if you host a version of your own, the people who play on it have to be able to get its source.

## file structure

```text
.
├── src/
│   ├── lib/
│   │   ├── chess/       # rules, exchanges, motifs, openings, pgn
│   │   ├── engine/      # stockfish in web workers, and the cached analyser
│   │   ├── maia/        # maia 3's encoding and its worker
│   │   ├── bots/        # the roster, personalities, how they pick, what they say
│   │   ├── faces/       # how the bots look
│   │   ├── review/      # expected points, move classes, accuracy
│   │   ├── coach/       # the notes and hints
│   │   ├── analysis/    # the review runner, the move tree, the graph
│   │   ├── game/        # a game's phases as a reducer, and the session that runs them
│   │   ├── puzzles/     # the catalog, the trainer, the picker, the rating
│   │   ├── online/      # links, encryption, the paths between browsers, the match
│   │   ├── sync/        # accounts and sync between devices
│   │   ├── store/       # indexeddb, import and export, the ratings
│   │   ├── board/       # the board, its themes, pieces and marks
│   │   ├── sound/       # the sounds, synthesized with ruido
│   │   └── ui/          # the component kit
│   ├── routes/          # the pages
│   └── service-worker/  # what makes it work offline
├── server/              # the rust server: the relay for friends, and sync
├── relay/               # the relay again in bun, for the dev server and the tests
├── static/              # the engine, maia, the puzzles, pieces, icons and fonts
├── scripts/             # everything that builds or checks the data above
├── docs/                # how each part works
├── nix/                 # the packages, the dev shell, the nixos module and its vm test
└── tests/               # end-to-end tests, on a phone and a desktop
```

## hacking on it

```bash
nix develop            # the toolchain

bun run check          # types
bun run lint           # prettier and the style lint
bun run test           # unit tests with the real engine, and the relay's

# end to end, on webkit at phone size and chromium at desktop size
PORT=4391 bunx playwright test

nix develop -c lock    # after changing dependencies, to refresh .bun.nix
```

the dev server passes `/relay/*` and `/sync/v1` on to `127.0.0.1:$RELAY_PORT`, 8790 unless you set it. the end-to-end tests start a relay of their own at `$PORT + 2000`.

some scripts measure the claims on this page. `scripts/calibrate.ts` rates the bots, `scripts/humanness-check.ts` compares them with people, `scripts/personalities-check.ts` shows that an attacker really attacks, and `scripts/coach-check.ts` holds the coach's verdicts against a deeper search. `docs/charts.py` draws the charts from what they found.

a pull request runs `nix flake check` and raises the version in `package.json`, unless it's labeled `no-release`. a new version on `main` gets built, cached and released by ci, and the `stable` branch moves to it.

---

the bots have feelings, sort of. pip will tell you you're really good even when you aren't.
