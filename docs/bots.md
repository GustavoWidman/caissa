# bots

how the forty-nine bots pick their moves, where their personalities come from, and what their ratings are worth. the short version is in [the readme](../readme.md#the-bots).

## the line-up

the bots go from pip at 250 to caissa at 3200. they come in eight rating bands of six, and the six in a band each have a different personality: attacker, defender, trickster, gambiteer, tactician, grinder, materialist, bookworm or wildcard. caissa sits on top, alone, as the engine at full strength.

## from 600 to 2600: maia

the bots listed from 600 to 2600 play with [maia 3](https://github.com/CSSLab/maia3), a network trained on lichess games to predict the move a player of a given rating makes. it reads the last eight positions and both ratings, and returns a probability for every legal move. the bot samples from those probabilities, so its mistakes are the ones people at its rating make, not the ones a weakened engine makes. the small model plays below its rating input from about 1300 up, so the stronger of these bots sharpen its probabilities and add the engine's value of each of its six likeliest moves: they still play moves people play, just the better ones. the model is 5 million parameters, 10.8 MB with its weights in float16, and runs on onnxruntime's webassembly build in a web worker in about 15 ms a move on a laptop. the site downloads it as it installs, and it stays for offline play.

## the rest: stockfish

the rest, the beginners below 600 and the masters above 2600, ask stockfish for several lines at a fixed node budget, then pick among them with a softmax whose temperature falls as the rating rises. the weak ones also play "hope chess": they judge a move by what they could do next if you passed, so a hanging piece costs them nothing and a capture looks great. they miss mates, follow the opening book for a few moves, and take longer to think when several moves are close. caissa is stockfish at full strength, and stockfish also does all the judging: the coach, the review, the eval bar.

## how human they are

[`scripts/humanness-check.ts`](../scripts/humanness-check.ts) measures the difference. on 400 positions per band from november 2026 lichess games, past the opening and after maia's training data, a bot playing with maia picked the move the human played 36 to 58% of the time, against 20 to 42% for the same bot picking among stockfish's lines. the gap is widest at club level: 50% against 27% for players rated 1400 to 1700. [the whole table](humanness.md) has how to run it.

## personalities

the personality bends the pick without touching the moves on offer. each move is read for what it does on the board, with no search: does it aim at the king, sacrifice on it, trade evenly, win material by a plain count, threaten a loose piece, castle, look odd, or offer a pawn early. each personality adds log-odds for the things it likes. on maia's probabilities they apply as they are; on stockfish's lines they are scaled by the bot's temperature, so a strong bot only leans among moves that are about as good. the attacker forgives part of what a sacrifice on the king costs. the trickster runs one short search on the capture you'd reach for first after each of its three best candidates, and likes the moves where that capture loses; once it is clearly lost it likes them a lot more. gambiteers, bookworms and wildcards steer harder toward their opening lines, and the leanings apply to book moves too, so a gambiteer offers the pawn and a materialist takes it. the extra engine work is bounded: a maia bot rates its six likeliest moves with one search, of 2,000 nodes or the node budget of its rating, and a trickster probes three more at 2,000 each.

`bun scripts/personalities-check.ts` shows the personalities are real: it plays every bot through a fixed set of positions and openings and prints how often each one aims at the king, sacrifices, trades, grabs material, sets traps, offers gambits, castles early and stays in the book.

## what they say

the bots also talk. besides a greeting and a line for the result, each has a line or two for your blunder, its own blunder, your brilliant or great move, its own check, and the game tipping into winning or losing big. it says them in the bubble over its name, at most once every six plies, and only about what the game already knows: blunders and brilliant moves need the coach or the move badges to have judged the move, so with every assist off a bot only calls its checks.

## ratings

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/ladder-dark.svg">
  <img src="img/ladder-light.svg" alt="the listed rating of 49 bots against the rating their games gave them. the points follow the diagonal from 250 to 3200, and 46 labels are inside the 95% interval. the others are otto, listed 600 and measured 790, yuki, listed 1500 and measured 1630, rustam, listed 3100 and measured 2990.">
</picture>

the ratings are estimates. `bun scripts/calibrate.ts --write` plays the bots against each other and against stockfish's own strength limit, then writes the ladder to [calibration.md](calibration.md). the latest run, about 24 games a match, put the listed rating of 46 of the 49 bots inside the 95% interval of its estimate. the misses: otto plays nearer 790 than 600, because maia's lowest rating is 600 and a materialist that never hangs a piece beats it; yuki plays nearer 1630 than 1500; and rustam tops out at 2990, where the node budget does. the intervals are about ±80 points in the middle of the ladder and twice that at the bottom, so neighbours within a band can swap places.
