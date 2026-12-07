/**
 * Times the review screen of a finished game in WebKit with an iPhone's user agent, as a
 * phone runs it: how long until its figures show, and until its analysis is done. With
 * `--reload-after <s>` the screen reloads that many seconds in, and the time after the reload
 * shows how much of the work done before it was kept. Start the dev server first
 * (`bunx vite dev`), then:
 *
 *   bun tests/review-speed.bench.ts [--url http://localhost:5173] [--runs 1] [--games master,immortal,amateur] [--reload-after 10]
 */
import { readFileSync } from 'node:fs';
import { devices, webkit, type Page } from '@playwright/test';

type Pgn = typeof import('#lib/chess/pgn.ts');
type Stores = typeof import('#lib/store/index.ts');

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
	const at = args.indexOf(name);
	return at >= 0 ? args.splice(at, 2)[1]! : fallback;
};
const url = option('--url', 'http://localhost:5173');
const runs = Number(option('--runs', '1'));
const games = option('--games', 'master,immortal,amateur').split(',');
const reloadAfter = Number(option('--reload-after', '0'));

const GAMES: Record<string, string> = {
	master: `1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7 8. Bh6 Bxh6
9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O 14. Nb3 exd4 15. Rxd4 c5
16. Rd1 Nb6 17. g3 Kb8 18. Na5 Ba8 19. Bh3 d5 20. Qf4+ Ka7 21. Rhe1 d4 22. Nd5 Nbxd5
23. exd5 Qd6 24. Rxd4 cxd4 25. Re7+ Kb6 26. Qxd4+ Kxa5 27. b4+ Ka4 28. Qc3 Qxd5 29. Ra7 Bb7
30. Rxb7 Qc4 31. Qxf6 Kxa3 32. Qxa6+ Kxb4 33. c3+ Kxc3 34. Qa1+ Kd2 35. Qb2+ Kd1 36. Bf1 Rd2
37. Rd7 Rxd7 38. Bxc4 bxc4 39. Qxh8 Rd3 40. Qa8 c3 41. Qa4+ Ke1 42. f4 f5 43. Kc1 Rd2
44. Qa7 1-0`,
	immortal: `1. e4 e5 2. f4 exf4 3. Bc4 Qh4+ 4. Kf1 b5 5. Bxb5 Nf6 6. Nf3 Qh6 7. d3 Nh5 8. Nh4 Qg5
9. Nf5 c6 10. g4 Nf6 11. Rg1 cxb5 12. h4 Qg6 13. h5 Qg5 14. Qf3 Ng8 15. Bxf4 Qf6 16. Nc3 Bc5
17. Nd5 Qxb2 18. Bd6 Bxg1 19. e5 Qxa1+ 20. Ke2 Na6 21. Nxg7+ Kd8 22. Qf6+ Nxf6 23. Be7# 1-0`,
	amateur: `1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1`
};

/** The review game of the end-to-end tests, as a template for a finished game against a bot. */
const TEMPLATE = JSON.parse(readFileSync('tests/fixtures/review-game.json', 'utf8')).games[0];

/** Records when the summary's figures first show and when the analysis is done. */
const MARKS = () => {
	const marks: { figures?: number; final?: number } = {};
	(window as unknown as { marks: typeof marks }).marks = marks;
	const check = () => {
		const accuracy = document.querySelector('.summary .accuracy')?.textContent?.trim() ?? '';
		if (marks.figures === undefined && /^\d/.test(accuracy)) marks.figures = performance.now();
		if (marks.final === undefined && document.querySelector('.status.settled'))
			marks.final = performance.now();
		if (marks.final === undefined) setTimeout(check, 20);
	};
	addEventListener('DOMContentLoaded', check);
};

async function putGame(page: Page, id: string, pgn: string) {
	await page.evaluate(
		async ({ id, pgn, template }) => {
			const load = (path: string) => import(/* @vite-ignore */ path);
			const { fromPgn } = (await load('/src/lib/chess/pgn.ts')) as Pgn;
			const { openStore } = (await load('/src/lib/store/index.ts')) as Stores;
			const parsed = fromPgn(pgn);
			if (!parsed.ok) throw new Error(parsed.error.kind);
			const store = await openStore();
			await store.games.put({
				...template,
				id,
				startFen: parsed.game.startFen,
				moves: parsed.game.moves,
				createdAt: Date.now(),
				updatedAt: Date.now()
			});
		},
		{ id, pgn, template: TEMPLATE }
	);
}

async function marks(page: Page, timeoutMs = 300_000) {
	await page.waitForFunction(
		() => (window as unknown as { marks: { final?: number } }).marks?.final !== undefined,
		undefined,
		{ timeout: timeoutMs, polling: 100 }
	);
	return page.evaluate(
		() => (window as unknown as { marks: { figures: number; final: number } }).marks
	);
}

const browser = await webkit.launch();
const context = await browser.newContext(devices['iPhone 13']);
await context.addInitScript(MARKS);
const page = await context.newPage();
// The dev server may reload the page once while it optimizes dependencies on first load.
await page.goto(url, { waitUntil: 'networkidle' });
await page.goto(url, { waitUntil: 'networkidle' });

const s = (ms: number | undefined) => (ms === undefined ? '–' : `${(ms / 1000).toFixed(1)} s`);
for (const name of games) {
	for (let run = 0; run < runs; run++) {
		const id = `bench-${name}-${Date.now()}`;
		await putGame(page, id, GAMES[name]!);
		await page.goto(`${url}/review/${id}`);
		let line: string;
		if (reloadAfter > 0) {
			await page.waitForTimeout(reloadAfter * 1000);
			await page.reload();
			const after = await marks(page);
			line = `reloaded at ${reloadAfter} s: figures ${s(after.figures)}, final ${s(after.final)} after the reload`;
		} else {
			const at = await marks(page);
			line = `figures ${s(at.figures)}, final ${s(at.final)}`;
		}
		console.log(`${name.padEnd(8)} run ${run + 1}: ${line}`);
	}
}
await browser.close();
