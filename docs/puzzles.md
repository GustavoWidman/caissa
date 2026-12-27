# puzzles

where the puzzles come from and how the next one is picked.

## picking 51,186 out of 6.2 million

the puzzles are from the [lichess puzzle database](https://database.lichess.org/#puzzles), which lichess gives away under cc0. `bun scripts/puzzles.ts` downloads the 300 mb database once into `~/.cache/caissa` and picks from its 6.2 million puzzles the ones whose rating has settled and that people liked. three tiers say how sure that is, the loosest a glicko deviation of 100 or less, a popularity of 80 or more out of 100 and 100 plays, and each band takes from the strictest tier first. each 100-point band from 400 to 2900 holds 2,000 puzzles, drawn by a hash of their ids so the mix of themes stays the database's, after every theme gets up to 40 of its own, so underpromotion still turns up near any rating. the last band, 2900 to 3000, has the 1,186 that qualify. every band is a file of about 90 kb gzipped, 2.4 mb in all, and the site keeps them all for offline play.

## solving

the opponent's move sets the puzzle up, and then it's yours. the solution's move is right, and so is any mate, as on lichess, since nothing answers a mate. a wrong move, a hint or a look at the solution fails the puzzle for the rating, and you can still retry it and play it to the end. a hint shows the piece to move, then the move. the analysis board opens on the puzzle once its result is in, since the engine gives the answer away. you can train one of lichess's themes, or a healthy mix, as lichess calls it.

## your rating

your puzzle rating is separate from your game rating and works the same way: a glicko-2 replay from 1500 over your results, each puzzle a game against its own rating and deviation. the next puzzle comes from within 25 points of it, a window that widens until an unplayed puzzle of your theme fits.
