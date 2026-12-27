# how human the bots play

how often a bot plays the move a person of its rating played in the same position. each row has 400 positions from rated blitz and rapid games on lichess in november 2026, past the opening and after maia's training data ends. the bot has no personality and sits in the middle of the band.

| mover’s rating | positions | engine lines |  Maia | Maia’s likeliest move |
| -------------- | --------: | -----------: | ----: | --------------------: |
| 600–900        |       400 |        19.5% | 35.8% |                 50.0% |
| 1000–1300      |       400 |        26.3% | 45.8% |                 56.3% |
| 1400–1700      |       400 |        26.5% | 50.3% |                 57.3% |
| 1800–2000      |       400 |        32.3% | 52.3% |                 58.3% |
| 2100–2300      |       400 |        37.0% | 55.3% |                 58.8% |
| 2400–2700      |       400 |        41.8% | 58.0% |                 60.0% |

- **engine lines** is the bot picking among stockfish's lines, the way the beginners and the masters do.
- **maia** is the same bot picking from maia's probabilities, the way the bots from 600 to 2600 do.
- **maia's likeliest move** is what a bot would score if it always played maia's first choice. the bots don't, because a person doesn't play the most popular move every time either.

the games come from the first 40 MB of the month's dump, about 367,000 positions after filtering, and aren't part of the repository:

```sh
curl -r 0-40000000 -o head.pgn.zst \
  https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst
zstd -dc head.pgn.zst > head.pgn   # it complains about the cut-off end, and only the last game is lost
bun scripts/humanness-check.ts head.pgn
```
