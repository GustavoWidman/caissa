# bot calibration

The ratings on the bots are estimates. They come from games between the bots and against
Stockfish's own strength limit, not from games against people, so treat them as a rough
guide to how a bot plays rather than a measured rating.

Regenerate this page with:

```sh
bun scripts/calibrate.ts --write
```

Latest run: 900 games, 106284 moves, 23 minutes on 6 processes.

## ratings

| bot     | listed | estimated |
| ------- | -----: | --------: |
| Pip     |    250 |       340 |
| Juniper |    400 |       460 |
| Otto    |    600 |       570 |
| Marisol |    800 |       730 |
| Bram    |   1000 |      1030 |
| Noor    |   1200 |      1250 |
| Felix   |   1400 |      1410 |
| Ingrid  |   1600 |      1630 |
| Dante   |   1800 |      1760 |
| Wen     |   2000 |      2030 |
| Sasha   |   2200 |      2320 |
| Theo    |   2500 |      2510 |
| Vega    |   2800 |      2900 |
| Caissa  |   3200 |      3080 |

## matches

The gap is the first player’s rating minus the second’s, from the match score, with its 95%
interval.

| match                            | games |       score | measured gap | interval     | listed gap |
| -------------------------------- | ----: | ----------: | -----------: | ------------ | ---------: |
| Juniper vs Pip                   |    30 |     20 – 10 |         +120 | 0 to +280    |       +150 |
| Otto vs Juniper                  |    30 | 19.5 – 10.5 |         +110 | -10 to +260  |       +200 |
| Marisol vs Otto                  |    30 |      21 – 9 |         +150 | +30 to +320  |       +200 |
| Bram vs Marisol                  |    30 |  25.5 – 4.5 |         +300 | +170 to +660 |       +200 |
| Noor vs Bram                     |    30 |  24.5 – 5.5 |         +260 | +130 to +530 |       +200 |
| Stockfish 1320 vs Bram           |    30 |      24 – 6 |         +240 | +110 to +490 |       +320 |
| Felix vs Noor                    |    30 | 19.5 – 10.5 |         +110 | -10 to +260  |       +200 |
| Stockfish 1320 vs Noor           |    30 |      21 – 9 |         +150 | +30 to +320  |       +120 |
| Ingrid vs Felix                  |    30 |  22.5 – 7.5 |         +190 | +70 to +390  |       +200 |
| Stockfish 1400 vs Felix          |    30 |     13 – 17 |          -50 | -190 to +80  |         +0 |
| Dante vs Ingrid                  |    30 |     16 – 14 |          +20 | -100 to +160 |       +200 |
| Stockfish 1600 vs Ingrid         |    30 | 17.5 – 12.5 |          +60 | -70 to +200  |         +0 |
| Wen vs Dante                     |    30 |      21 – 9 |         +150 | +30 to +320  |       +200 |
| Stockfish 1800 vs Dante          |    30 |     16 – 14 |          +20 | -100 to +160 |         +0 |
| Sasha vs Wen                     |    30 |      24 – 6 |         +240 | +110 to +490 |       +200 |
| Stockfish 2000 vs Wen            |    30 | 11.5 – 18.5 |          -80 | -230 to +40  |         +0 |
| Theo vs Sasha                    |    30 | 19.5 – 10.5 |         +110 | -10 to +260  |       +300 |
| Stockfish 2200 vs Sasha          |    30 | 11.5 – 18.5 |          -80 | -230 to +40  |         +0 |
| Vega vs Theo                     |    30 |      27 – 3 |         +380 | +230 to +710 |       +300 |
| Stockfish 2500 vs Theo           |    30 |     12 – 18 |          -70 | -220 to +50  |         +0 |
| Caissa vs Vega                   |    30 |     19 – 11 |          +90 | -30 to +250  |       +400 |
| Stockfish 2800 vs Vega           |    30 |     14 – 16 |          -20 | -160 to +100 |         +0 |
| Stockfish 3190 vs Caissa         |    30 | 16.5 – 13.5 |          +30 | -90 to +170  |        -10 |
| Stockfish 1400 vs Stockfish 1320 |    30 | 15.5 – 14.5 |          +10 | -120 to +140 |        +80 |
| Stockfish 1600 vs Stockfish 1400 |    30 |      28 – 2 |         +460 | +290 to +710 |       +200 |
| Stockfish 1800 vs Stockfish 1600 |    30 |  25.5 – 4.5 |         +300 | +170 to +660 |       +200 |
| Stockfish 2000 vs Stockfish 1800 |    30 |     19 – 11 |          +90 | -30 to +250  |       +200 |
| Stockfish 2200 vs Stockfish 2000 |    30 |      27 – 3 |         +380 | +230 to +710 |       +200 |
| Stockfish 2500 vs Stockfish 2200 |    30 |      22 – 8 |         +180 | +50 to +370  |       +300 |
| Stockfish 2800 vs Stockfish 2500 |    30 |  29.5 – 0.5 |         +710 | +390 to +710 |       +300 |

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
