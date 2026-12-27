# how moves are judged

one function decides what a move is worth, for the badges, the coach and the review alike. this page has that function, what the board shows you during a game, and how your rating comes out of it.

## the classes

every judgement goes through `judgeMove` in [`src/lib/review/judge.ts`](../src/lib/review/judge.ts), which turns engine scores into expected points and reads the class off one threshold table: the engine's own move or under 0.005 points lost is best, under 0.02 excellent, under 0.05 good, under 0.10 an inaccuracy, under 0.20 a mistake, and anything above that a blunder. brilliant, great, miss, book and forced have their own rules in the same file.

## during a game

the coach judges your move while the bot is still thinking, and holds the bot's reply for up to 1.5 s while it does. a blunder or a miss pauses the game with a note that names the piece, the square and the better move, plus arrows for both. you can try again or play on. a mistake gets the same note while the bot answers. at the game's depth of 12, one move in ten lands 0.05 points or more from where a depth-20 search puts it, enough to push an inaccuracy over the mistake line. no blunder changed class that way, so blunders and misses are the ones worth stopping for. a best or brilliant move gets a word of praise, and when the bot blunders, the coach tells you there is something to find.

`bun --conditions=browser scripts/coach-check.ts` replays seven games through the real game session and engine and compares every live verdict with a depth-20 one.

## what the board shows

- **the evaluation bar** streams the engine's score for the position on screen.
- **move badges** label every move, from brilliant to blunder, with the move's squares tinted in the badge's colour. a brilliant move gets a flourish once the pieces stop, and a bot waits for it before replying, on its own clock. "celebrate brilliant moves" under more → gameplay turns it off, and it stays off with animation off or reduced motion.
- **undefended pieces** get a small amber badge in their corner, and a red one when something is also attacking them.
- **pinned pieces** get a blue pin badge.
- **a checkable king** gets a red plus when the other side has a check available.
- **trapped pieces** get a violet lock when they're attacked at a loss and every square they can reach loses them too.

the assists only draw badges, and leave the arrows to you and the coach. right-drag one, or tap two squares in draw mode on a phone. a right-click tints a square. knight arrows bend into an l instead of cutting a diagonal, since that's how the knight gets there.

## in a review

opening a finished game in review analyses every position on a pool of engines: four on a desktop, two on a phone, one thread each. a depth-10 pass fills the summary in about half a second, then a depth-18 pass replaces it move by move. a 35-move game takes about 20 s on a desktop, and longer on a phone. the result is cached, so opening the same review again starts no engine at all.

## your rating

a game counts toward your rating only when every assist stayed off for the whole game. the game keeps a record of every assist that was ever on.

the rating itself is never stored. it's a glicko-2 replay over your rated games, starting at 1500, worked out again whenever a page needs it, so two devices with the same games always agree on it.
