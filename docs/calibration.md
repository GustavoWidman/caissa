# bot calibration

The ratings on the bots are estimates. They come from games between the bots and against
Stockfish's own strength limit, not from games against people, so treat them as a rough
guide to how a bot plays rather than a measured rating.

Regenerate this page with:

```sh
bun scripts/calibrate.ts --write
```

Latest run: 2255 games, 250832 moves, on 6 processes. 2255 of the games were kept from earlier runs, and the matches of every bot retuned since were played again.

## ratings

The interval is 95%, from the curvature of the likelihood at the estimate, so it ignores
the error in the neighbours a bot is measured against.

| bot       | band      | personality | listed | estimated | interval     |
| --------- | --------- | ----------- | -----: | --------: | ------------ |
| Pip       | 250–550   | Wildcard    |    250 |       190 | 30 to 350    |
| Tobi      | 250–550   | Materialist |    300 |       390 | 290 to 500   |
| Hana      | 250–550   | Defender    |    350 |       320 | 220 to 420   |
| Juniper   | 250–550   | Attacker    |    400 |       390 | 290 to 490   |
| Ravi      | 250–550   | Trickster   |    475 |       500 | 400 to 600   |
| Elif      | 250–550   | Bookworm    |    550 |       570 | 470 to 680   |
| Otto      | 600–900   | Materialist |    600 |       790 | 680 to 890   |
| Mateus    | 600–900   | Gambiteer   |    650 |       720 | 620 to 820   |
| Zara      | 600–900   | Tactician   |    700 |       670 | 570 to 780   |
| Henrik    | 600–900   | Grinder     |    750 |       840 | 740 to 940   |
| Marisol   | 600–900   | Wildcard    |    800 |       870 | 770 to 970   |
| Kasia     | 600–900   | Defender    |    900 |       930 | 830 to 1030  |
| Bram      | 1000–1300 | Defender    |   1000 |      1060 | 970 to 1140  |
| Kofi      | 1000–1300 | Attacker    |   1050 |      1000 | 910 to 1090  |
| Linh      | 1000–1300 | Bookworm    |   1100 |      1140 | 1060 to 1230 |
| Diego     | 1000–1300 | Trickster   |   1150 |      1170 | 1080 to 1250 |
| Noor      | 1000–1300 | Tactician   |   1200 |      1130 | 1040 to 1220 |
| Saoirse   | 1000–1300 | Gambiteer   |   1300 |      1370 | 1280 to 1450 |
| Felix     | 1400–1700 | Attacker    |   1400 |      1430 | 1350 to 1510 |
| Bogdan    | 1400–1700 | Materialist |   1450 |      1510 | 1430 to 1590 |
| Yuki      | 1400–1700 | Wildcard    |   1500 |      1630 | 1550 to 1720 |
| Tariq     | 1400–1700 | Trickster   |   1550 |      1510 | 1430 to 1590 |
| Ingrid    | 1400–1700 | Grinder     |   1600 |      1570 | 1490 to 1650 |
| Anouk     | 1400–1700 | Bookworm    |   1700 |      1660 | 1580 to 1740 |
| Dante     | 1800–2000 | Tactician   |   1800 |      1790 | 1710 to 1880 |
| Rafael    | 1800–2000 | Gambiteer   |   1840 |      1840 | 1760 to 1920 |
| Greta     | 1800–2000 | Defender    |   1880 |      1930 | 1850 to 2010 |
| Leilani   | 1800–2000 | Wildcard    |   1920 |      1980 | 1900 to 2060 |
| Farid     | 1800–2000 | Materialist |   1960 |      1930 | 1850 to 2010 |
| Wen       | 1800–2000 | Bookworm    |   2000 |      2060 | 1980 to 2140 |
| Esperanza | 2100–2300 | Trickster   |   2100 |      2090 | 2010 to 2170 |
| Arjun     | 2100–2300 | Attacker    |   2140 |      2140 | 2060 to 2220 |
| Beatriz   | 2100–2300 | Gambiteer   |   2180 |      2140 | 2060 to 2220 |
| Sasha     | 2100–2300 | Grinder     |   2200 |      2130 | 2050 to 2210 |
| Emeka     | 2100–2300 | Tactician   |   2250 |      2180 | 2100 to 2260 |
| Mei       | 2100–2300 | Bookworm    |   2300 |      2260 | 2180 to 2350 |
| Sione     | 2400–2700 | Wildcard    |   2400 |      2370 | 2290 to 2450 |
| Oksana    | 2400–2700 | Materialist |   2450 |      2490 | 2410 to 2570 |
| Theo      | 2400–2700 | Defender    |   2500 |      2470 | 2390 to 2550 |
| Lars      | 2400–2700 | Attacker    |   2550 |      2490 | 2410 to 2570 |
| Imani     | 2400–2700 | Trickster   |   2600 |      2570 | 2490 to 2660 |
| Joaquín   | 2400–2700 | Grinder     |   2700 |      2740 | 2660 to 2830 |
| Vega      | 2800+     | Tactician   |   2800 |      2790 | 2710 to 2870 |
| Desmond   | 2800+     | Gambiteer   |   2850 |      2850 | 2770 to 2940 |
| Liesel    | 2800+     | Bookworm    |   2900 |      2900 | 2820 to 2980 |
| Yusuf     | 2800+     | Defender    |   2950 |      2910 | 2830 to 2990 |
| Chiara    | 2800+     | Grinder     |   3000 |      3010 | 2930 to 3090 |
| Rustam    | 2800+     | Attacker    |   3100 |      2990 | 2910 to 3080 |
| Caissa    | 2800+     | engine      |   3200 |      3130 | 3020 to 3230 |

## matches

The gap is the first player’s rating minus the second’s, from the match score, with its 95%
interval.

| match                            | games |       score | measured gap | interval     | listed gap |
| -------------------------------- | ----: | ----------: | -----------: | ------------ | ---------: |
| Tobi vs Pip                      |    24 |  18.5 – 5.5 |         +210 | +70 to +470  |        +50 |
| Hana vs Tobi                     |    24 |  9.5 – 14.5 |          -70 | -240 to +60  |        +50 |
| Juniper vs Hana                  |    24 |  14.5 – 9.5 |          +70 | -60 to +240  |        +50 |
| Ravi vs Juniper                  |    24 |  15.5 – 8.5 |         +100 | -30 to +280  |        +80 |
| Elif vs Ravi                     |    24 |  14.5 – 9.5 |          +70 | -60 to +240  |        +80 |
| Otto vs Elif                     |    24 |  18.5 – 5.5 |         +210 | +70 to +470  |        +50 |
| Mateus vs Otto                   |    24 |  9.5 – 14.5 |          -70 | -240 to +60  |        +50 |
| Zara vs Mateus                   |    24 |     10 – 14 |          -60 | -220 to +80  |        +50 |
| Henrik vs Zara                   |    24 |      17 – 7 |         +150 | +20 to +360  |        +50 |
| Marisol vs Henrik                |    24 | 12.5 – 11.5 |          +10 | -130 to +160 |        +50 |
| Kasia vs Marisol                 |    24 | 13.5 – 10.5 |          +40 | -100 to +200 |       +100 |
| Bram vs Kasia                    |    24 |  15.5 – 8.5 |         +100 | -30 to +280  |       +100 |
| Kofi vs Bram                     |    24 |      9 – 15 |          -90 | -260 to +50  |        +50 |
| Stockfish 1320 vs Bram           |    24 |      20 – 4 |         +280 | +130 to +670 |       +320 |
| Linh vs Kofi                     |    24 |  16.5 – 7.5 |         +140 | +0 to +330   |        +50 |
| Stockfish 1320 vs Kofi           |    24 |      20 – 4 |         +280 | +130 to +670 |       +270 |
| Diego vs Linh                    |    24 |     12 – 12 |           +0 | -150 to +150 |        +50 |
| Stockfish 1320 vs Linh           |    24 |      18 – 6 |         +190 | +50 to +430  |       +220 |
| Noor vs Diego                    |    24 | 10.5 – 13.5 |          -40 | -200 to +100 |        +50 |
| Stockfish 1320 vs Diego          |    24 |  16.5 – 7.5 |         +140 | +0 to +330   |       +170 |
| Saoirse vs Noor                  |    24 |  19.5 – 4.5 |         +250 | +110 to +600 |       +100 |
| Stockfish 1320 vs Noor           |    24 |  17.5 – 6.5 |         +170 | +40 to +400  |       +120 |
| Felix vs Saoirse                 |    24 |     12 – 12 |           +0 | -150 to +150 |       +100 |
| Stockfish 1320 vs Saoirse        |    24 | 12.5 – 11.5 |          +10 | -130 to +160 |        +20 |
| Bogdan vs Felix                  |    24 |     14 – 10 |          +60 | -80 to +220  |        +50 |
| Stockfish 1400 vs Felix          |    24 |     10 – 14 |          -60 | -220 to +80  |         +0 |
| Yuki vs Bogdan                   |    24 |      15 – 9 |          +90 | -50 to +260  |        +50 |
| Stockfish 1500 vs Bogdan         |    24 | 11.5 – 12.5 |          -10 | -160 to +130 |        +50 |
| Tariq vs Yuki                    |    24 |  7.5 – 16.5 |         -140 | -330 to 0    |        +50 |
| Stockfish 1500 vs Yuki           |    24 |      7 – 17 |         -150 | -360 to -20  |         +0 |
| Ingrid vs Tariq                  |    24 |     11 – 13 |          -30 | -180 to +110 |        +50 |
| Stockfish 1600 vs Tariq          |    24 |  17.5 – 6.5 |         +170 | +40 to +400  |        +50 |
| Anouk vs Ingrid                  |    24 |     12 – 12 |           +0 | -150 to +150 |       +100 |
| Stockfish 1600 vs Ingrid         |    24 | 13.5 – 10.5 |          +40 | -100 to +200 |         +0 |
| Dante vs Anouk                   |    24 |     14 – 10 |          +60 | -80 to +220  |       +100 |
| Stockfish 1700 vs Anouk          |    24 | 12.5 – 11.5 |          +10 | -130 to +160 |         +0 |
| Rafael vs Dante                  |    24 |     11 – 13 |          -30 | -180 to +110 |        +40 |
| Stockfish 1800 vs Dante          |    24 | 12.5 – 11.5 |          +10 | -130 to +160 |         +0 |
| Greta vs Rafael                  |    24 |     11 – 13 |          -30 | -180 to +110 |        +40 |
| Stockfish 1800 vs Rafael         |    24 |     12 – 12 |           +0 | -150 to +150 |        -40 |
| Leilani vs Greta                 |    24 | 11.5 – 12.5 |          -10 | -160 to +130 |        +40 |
| Stockfish 1900 vs Greta          |    24 |      9 – 15 |          -90 | -260 to +50  |        +20 |
| Farid vs Leilani                 |    24 | 10.5 – 13.5 |          -40 | -200 to +100 |        +40 |
| Stockfish 1900 vs Leilani        |    24 |  6.5 – 17.5 |         -170 | -400 to -40  |        -20 |
| Wen vs Farid                     |    24 | 13.5 – 10.5 |          +40 | -100 to +200 |        +40 |
| Stockfish 2000 vs Farid          |    24 |  17.5 – 6.5 |         +170 | +40 to +400  |        +40 |
| Esperanza vs Wen                 |    24 |     12 – 12 |           +0 | -150 to +150 |       +100 |
| Stockfish 2000 vs Wen            |    24 |      8 – 16 |         -120 | -310 to +20  |         +0 |
| Arjun vs Esperanza               |    24 |     14 – 10 |          +60 | -80 to +220  |        +40 |
| Stockfish 2100 vs Esperanza      |    24 |     11 – 13 |          -30 | -180 to +110 |         +0 |
| Beatriz vs Arjun                 |    24 | 11.5 – 12.5 |          -10 | -160 to +130 |        +40 |
| Stockfish 2100 vs Arjun          |    24 | 11.5 – 12.5 |          -10 | -160 to +130 |        -40 |
| Sasha vs Beatriz                 |    24 |     13 – 11 |          +30 | -110 to +180 |        +20 |
| Stockfish 2200 vs Beatriz        |    24 |     12 – 12 |           +0 | -150 to +150 |        +20 |
| Emeka vs Sasha                   |    24 |     13 – 11 |          +30 | -110 to +180 |        +50 |
| Stockfish 2200 vs Sasha          |    24 |      17 – 7 |         +150 | +20 to +360  |         +0 |
| Mei vs Emeka                     |    24 |  15.5 – 8.5 |         +100 | -30 to +280  |        +50 |
| Stockfish 2300 vs Emeka          |    24 |  14.5 – 9.5 |          +70 | -60 to +240  |        +50 |
| Sione vs Mei                     |    24 |      16 – 8 |         +120 | -20 to +310  |       +100 |
| Stockfish 2300 vs Mei            |    24 | 13.5 – 10.5 |          +40 | -100 to +200 |         +0 |
| Oksana vs Sione                  |    24 |      15 – 9 |          +90 | -50 to +260  |        +50 |
| Stockfish 2400 vs Sione          |    24 |  14.5 – 9.5 |          +70 | -60 to +240  |         +0 |
| Theo vs Oksana                   |    24 |     11 – 13 |          -30 | -180 to +110 |        +50 |
| Stockfish 2500 vs Oksana         |    24 | 11.5 – 12.5 |          -10 | -160 to +130 |        +50 |
| Lars vs Theo                     |    24 | 12.5 – 11.5 |          +10 | -130 to +160 |        +50 |
| Stockfish 2500 vs Theo           |    24 |     13 – 11 |          +30 | -110 to +180 |         +0 |
| Imani vs Lars                    |    24 |     14 – 10 |          +60 | -80 to +220  |        +50 |
| Stockfish 2600 vs Lars           |    24 |  16.5 – 7.5 |         +140 | +0 to +330   |        +50 |
| Joaquín vs Imani                 |    24 |  18.5 – 5.5 |         +210 | +70 to +470  |       +100 |
| Stockfish 2600 vs Imani          |    24 |     11 – 13 |          -30 | -180 to +110 |         +0 |
| Vega vs Joaquín                  |    24 |  14.5 – 9.5 |          +70 | -60 to +240  |       +100 |
| Stockfish 2700 vs Joaquín        |    24 | 10.5 – 13.5 |          -40 | -200 to +100 |         +0 |
| Desmond vs Vega                  |    24 |     14 – 10 |          +60 | -80 to +220  |        +50 |
| Stockfish 2800 vs Vega           |    24 | 13.5 – 10.5 |          +40 | -100 to +200 |         +0 |
| Liesel vs Desmond                |    24 | 13.5 – 10.5 |          +40 | -100 to +200 |        +50 |
| Stockfish 2900 vs Desmond        |    24 | 13.5 – 10.5 |          +40 | -100 to +200 |        +50 |
| Yusuf vs Liesel                  |    24 | 12.5 – 11.5 |          +10 | -130 to +160 |        +50 |
| Stockfish 2900 vs Liesel         |    24 | 11.5 – 12.5 |          -10 | -160 to +130 |         +0 |
| Chiara vs Yusuf                  |    24 |      16 – 8 |         +120 | -20 to +310  |        +50 |
| Stockfish 3000 vs Yusuf          |    24 |  14.5 – 9.5 |          +70 | -60 to +240  |        +50 |
| Rustam vs Chiara                 |    24 | 11.5 – 12.5 |          -10 | -160 to +130 |       +100 |
| Stockfish 3000 vs Chiara         |    24 | 12.5 – 11.5 |          +10 | -130 to +160 |         +0 |
| Caissa vs Rustam                 |    24 |      15 – 9 |          +90 | -50 to +260  |       +100 |
| Stockfish 3100 vs Rustam         |    24 |      17 – 7 |         +150 | +20 to +360  |         +0 |
| Stockfish 3190 vs Caissa         |    24 |     13 – 11 |          +30 | -110 to +180 |        -10 |
| Stockfish 1400 vs Stockfish 1320 |    12 |   6.5 – 5.5 |          +30 | -180 to +270 |        +80 |
| Stockfish 1500 vs Stockfish 1400 |    12 |       7 – 5 |          +60 | -140 to +320 |       +100 |
| Stockfish 1600 vs Stockfish 1500 |    12 |  10.5 – 1.5 |         +340 | +140 to +540 |       +100 |
| Stockfish 1700 vs Stockfish 1600 |    12 |       5 – 7 |          -60 | -320 to +140 |       +100 |
| Stockfish 1800 vs Stockfish 1700 |    12 |       8 – 4 |         +120 | -70 to +460  |       +100 |
| Stockfish 1900 vs Stockfish 1800 |    12 |       5 – 7 |          -60 | -320 to +140 |       +100 |
| Stockfish 2000 vs Stockfish 1900 |    12 |   8.5 – 3.5 |         +150 | -30 to +540  |       +100 |
| Stockfish 2100 vs Stockfish 2000 |    12 |       5 – 7 |          -60 | -320 to +140 |       +100 |
| Stockfish 2200 vs Stockfish 2100 |    12 |       9 – 3 |         +190 | +0 to +540   |       +100 |
| Stockfish 2300 vs Stockfish 2200 |    12 |       7 – 5 |          +60 | -140 to +320 |       +100 |
| Stockfish 2400 vs Stockfish 2300 |    12 |       9 – 3 |         +190 | +0 to +540   |       +100 |
| Stockfish 2500 vs Stockfish 2400 |    12 |       5 – 7 |          -60 | -320 to +140 |       +100 |
| Stockfish 2600 vs Stockfish 2500 |    12 |       8 – 4 |         +120 | -70 to +460  |       +100 |
| Stockfish 2700 vs Stockfish 2600 |    12 |       8 – 4 |         +120 | -70 to +460  |       +100 |
| Stockfish 2800 vs Stockfish 2700 |    12 |   9.5 – 2.5 |         +230 | +40 to +540  |       +100 |
| Stockfish 2900 vs Stockfish 2800 |    12 |   7.5 – 4.5 |          +90 | -110 to +380 |       +100 |
| Stockfish 3000 vs Stockfish 2900 |    11 |   6.5 – 4.5 |          +60 | -150 to +350 |       +100 |
| Stockfish 3100 vs Stockfish 3000 |    12 |   7.5 – 4.5 |          +90 | -110 to +380 |       +100 |

## method

- Adjacent bots play each other from book openings of four to eight plies, each opening once
  with each colour. Games end by the rules or as a draw after 300 plies.
- Bots rated 1000 and up also play Stockfish 19 lite with `UCI_LimitStrength` and `UCI_Elo`
  set to the bot's rating rounded to the hundred, within Stockfish's 1320 to 3190.
  Stockfish fits that scale to engine rating lists with its full network, and the lite
  network may sit off it. The Stockfish-against-Stockfish matches, with half as many
  games, show how even its steps are here.
- Bots listed from 600 to 2600 play with Maia 3, so their games give Maia the positions
  that came before. Those games run Maia under bun on the same WebAssembly build the
  browser runs.
- The estimates maximise the likelihood of all results with the Stockfish players fixed at
  their Elo, plus one virtual draw per bot against its listed rating.
- Bots below 1000 are tied to the scale only through their neighbours, so their estimates
  carry the most error.
