# Lichess puzzles

The puzzles here come from the [Lichess puzzle database](https://database.lichess.org/#puzzles),
which lichess.org releases under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): no rights reserved. Each puzzle was
generated from a game played on lichess.org and rated by the people who solved it there.

| Part                 | Source                                                                                       | License          |
| -------------------- | -------------------------------------------------------------------------------------------- | ---------------- |
| Puzzles              | [database.lichess.org](https://database.lichess.org/#puzzles)                                | CC0 1.0          |
| Selection and shards | [`scripts/puzzles.ts`](https://github.com/GustavoWidman/caissa/blob/main/scripts/puzzles.ts) | GPL-3.0 or later |

The script picks about 51,000 of the database's puzzles: 2,000 in each 100-point band from 400 to
2900, and the 1,186 that qualify from 2900 to 3000. A puzzle qualifies when its rating has
settled and its players liked it, and each band covers every theme it can. The script reads the
database snapshot named in `src/lib/puzzles/catalog.json` and gives the same files for the same
snapshot.

Every puzzle keeps its lichess id, so `https://lichess.org/training/<id>` opens it on lichess.org.
