# bot calibration

The ratings on the bots are estimates. They come from games between the bots and against
Stockfish's own strength limit, not from games against people, so treat them as a rough
guide to how a bot plays rather than a measured rating.

Regenerate this page with:

```sh
bun scripts/calibrate.ts --write
```

Latest run: 600 games, 71525 moves, 20 minutes on 6 processes.

## ratings

| bot     | listed | estimated |
| ------- | -----: | --------: |
| Pip     |    250 |       130 |
| Juniper |    400 |       460 |
| Otto    |    600 |       640 |
| Marisol |    800 |       770 |
| Bram    |   1000 |      1040 |
| Noor    |   1200 |      1260 |
| Felix   |   1400 |      1470 |
| Ingrid  |   1600 |      1640 |
| Dante   |   1800 |      1690 |
| Wen     |   2000 |      2020 |
| Sasha   |   2200 |      2280 |
| Theo    |   2500 |      2530 |
| Vega    |   2800 |      2850 |
| Caissa  |   3200 |      3060 |

## matches

The gap is the first player’s rating minus the second’s, from the match score, with its 95%
interval.

| match                            | games |      score | measured gap | interval     | listed gap |
| -------------------------------- | ----: | ---------: | -----------: | ------------ | ---------: |
| Juniper vs Pip                   |    20 | 17.5 – 2.5 |         +340 | +170 to +640 |       +150 |
| Otto vs Juniper                  |    20 |     15 – 5 |         +190 | +40 to +480  |       +200 |
| Marisol vs Otto                  |    20 | 13.5 – 6.5 |         +130 | -20 to +350  |       +200 |
| Bram vs Marisol                  |    20 | 16.5 – 3.5 |         +270 | +110 to +640 |       +200 |
| Noor vs Bram                     |    20 |     16 – 4 |         +240 | +90 to +640  |       +200 |
| Stockfish 1320 vs Bram           |    20 | 16.5 – 3.5 |         +270 | +110 to +640 |       +320 |
| Felix vs Noor                    |    20 |     15 – 5 |         +190 | +40 to +480  |       +200 |
| Stockfish 1320 vs Noor           |    20 |     12 – 8 |          +70 | -80 to +260  |       +120 |
| Ingrid vs Felix                  |    20 | 14.5 – 5.5 |         +170 | +20 to +430  |       +200 |
| Stockfish 1400 vs Felix          |    20 |     8 – 12 |          -70 | -260 to +80  |         +0 |
| Dante vs Ingrid                  |    20 | 8.5 – 11.5 |          -50 | -230 to +100 |       +200 |
| Stockfish 1600 vs Ingrid         |    20 | 11.5 – 8.5 |          +50 | -100 to +230 |         +0 |
| Wen vs Dante                     |    20 | 13.5 – 6.5 |         +130 | -20 to +350  |       +200 |
| Stockfish 1800 vs Dante          |    20 |     14 – 6 |         +150 | 0 to +380    |         +0 |
| Sasha vs Wen                     |    20 | 16.5 – 3.5 |         +270 | +110 to +640 |       +200 |
| Stockfish 2000 vs Wen            |    20 | 5.5 – 14.5 |         -170 | -430 to -20  |         +0 |
| Theo vs Sasha                    |    20 |     14 – 6 |         +150 | 0 to +380    |       +300 |
| Stockfish 2200 vs Sasha          |    20 |    10 – 10 |           +0 | -160 to +160 |         +0 |
| Vega vs Theo                     |    20 |     17 – 3 |         +300 | +140 to +640 |       +300 |
| Stockfish 2500 vs Theo           |    20 |     7 – 13 |         -110 | -310 to +40  |         +0 |
| Caissa vs Vega                   |    20 |     13 – 7 |         +110 | -40 to +310  |       +400 |
| Stockfish 2800 vs Vega           |    20 | 10.5 – 9.5 |          +20 | -140 to +190 |         +0 |
| Stockfish 3190 vs Caissa         |    20 | 11.5 – 8.5 |          +50 | -100 to +230 |        -10 |
| Stockfish 1400 vs Stockfish 1320 |    20 |     11 – 9 |          +30 | -120 to +210 |        +80 |
| Stockfish 1600 vs Stockfish 1400 |    20 |     18 – 2 |         +380 | +210 to +640 |       +200 |
| Stockfish 1800 vs Stockfish 1600 |    20 | 14.5 – 5.5 |         +170 | +20 to +430  |       +200 |
| Stockfish 2000 vs Stockfish 1800 |    20 |     14 – 6 |         +150 | 0 to +380    |       +200 |
| Stockfish 2200 vs Stockfish 2000 |    20 |     17 – 3 |         +300 | +140 to +640 |       +200 |
| Stockfish 2500 vs Stockfish 2200 |    20 |     14 – 6 |         +150 | 0 to +380    |       +300 |
| Stockfish 2800 vs Stockfish 2500 |    20 |     19 – 1 |         +510 | +300 to +640 |       +300 |

## method

- Adjacent bots play each other from book openings of four to eight plies, each opening once
  with each colour. Games end by the rules or as a draw after 300 plies.
- Bots rated 1000 and up also play Stockfish 19 lite with `UCI_LimitStrength` and `UCI_Elo`
  set to the bot's rating, within Stockfish's 1320 to 3190. Stockfish fits that scale to
  engine rating lists with its full network, and the lite network may sit off it. The
  Stockfish-against-Stockfish matches show how even its steps are here.
- The estimates maximise the likelihood of all results with the Stockfish players fixed at
  their Elo, plus one virtual draw per bot against its listed rating.
- Bots below 1000 are tied to the scale only through their neighbours, so their estimates
  carry the most error.
