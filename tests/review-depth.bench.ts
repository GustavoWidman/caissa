/**
 * Times a full review of a 44-move master game in desktop Chromium at several depths, with
 * the same pool the review screen uses. Start the dev server first (`bunx vite dev`), then:
 *
 *   bun tests/review-depth.bench.ts [depth ...] [--url http://localhost:5173] [--runs 2]
 */
import { chromium } from '@playwright/test';

type Pgn = typeof import('#lib/chess/pgn.ts');
type Runner = typeof import('#lib/analysis/runner.ts');
type Engines = typeof import('#lib/engine/index.ts');

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
	const at = args.indexOf(name);
	return at >= 0 ? args.splice(at, 2)[1]! : fallback;
};
const url = option('--url', 'http://localhost:5173');
const runs = Number(option('--runs', '2'));
const depths = args.length ? args.map(Number) : [14, 16, 18];

// Kasparov v Topalov, Wijk aan Zee 1999.
const PGN = `1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7 8. Bh6 Bxh6
9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O 14. Nb3 exd4 15. Rxd4 c5
16. Rd1 Nb6 17. g3 Kb8 18. Na5 Ba8 19. Bh3 d5 20. Qf4+ Ka7 21. Rhe1 d4 22. Nd5 Nbxd5
23. exd5 Qd6 24. Rxd4 cxd4 25. Re7+ Kb6 26. Qxd4+ Kxa5 27. b4+ Ka4 28. Qc3 Qxd5 29. Ra7 Bb7
30. Rxb7 Qc4 31. Qxf6 Kxa3 32. Qxa6+ Kxb4 33. c3+ Kxc3 34. Qa1+ Kd2 35. Qb2+ Kd1 36. Bf1 Rd2
37. Rd7 Rxd7 38. Bxc4 bxc4 39. Qxh8 Rd3 40. Qa8 c3 41. Qa4+ Ke1 42. f4 f5 43. Kc1 Rd2
44. Qa7 1-0`;

const browser = await chromium.launch();
const page = await browser.newPage();
// The dev server may reload the page once while it optimizes dependencies on first load.
await page.goto(url, { waitUntil: 'networkidle' });
await page.goto(url, { waitUntil: 'networkidle' });
const isolated = await page.evaluate(() => crossOriginIsolated);
console.log(
	`cores ${await page.evaluate(() => navigator.hardwareConcurrency)}, isolated ${isolated}`
);

for (const depth of depths) {
	for (let run = 0; run < runs; run++) {
		const result = await page.evaluate(
			async ({ pgn, depth }) => {
				// The dev server serves the app's modules by path.
				const load = (path: string) => import(/* @vite-ignore */ path);
				const { fromPgn } = (await load('/src/lib/chess/pgn.ts')) as Pgn;
				const { analyseGame } = (await load('/src/lib/analysis/runner.ts')) as Runner;
				const { createPool } = (await load('/src/lib/engine/index.ts')) as Engines;
				const parsed = fromPgn(pgn);
				if (!parsed.ok) throw new Error(parsed.error.kind);
				let size = 0;
				const started = performance.now();
				let summaryAt = 0;
				await analyseGame({
					openPool: async () => {
						const pool = await createPool();
						size = pool.size;
						return pool;
					},
					startFen: parsed.game.startFen,
					moves: parsed.game.moves,
					depth,
					onProgress: ({ evals, total }) => {
						if (!summaryAt && evals.length === total) summaryAt = performance.now() - started;
					}
				});
				const total = performance.now() - started;
				return { plies: parsed.game.moves.length, size, summaryAt, total };
			},
			{ pgn: PGN, depth }
		);
		console.log(
			`depth ${depth} run ${run + 1}: ${(result.total / 1000).toFixed(1)} s for ${result.plies} plies ` +
				`on ${result.size} engines, summary after ${(result.summaryAt / 1000).toFixed(1)} s`
		);
	}
}
await browser.close();
