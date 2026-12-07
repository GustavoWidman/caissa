/**
 * Times the review screen of a finished game in WebKit with an iPhone's user agent, as a
 * phone runs it: how long until its figures show, and until its analysis is done. With
 * `--reload-after <s>` the screen reloads that many seconds in, and the time after the reload
 * shows how much of the work done before it was kept.
 *
 * With `--play <moves>` it plays a game against Pip instead, through the game session the play
 * screen runs, thinking `--think <s>` seconds before each of its random moves, then resigns. It
 * reports how many positions the review still had to search when the game ended, and times the
 * review from there. `--no-ahead` plays it without the analysis the session runs meanwhile.
 *
 * Start the dev server first (`bunx vite dev`), then:
 *
 *   bun tests/review-speed.bench.ts [--url http://localhost:5173] [--runs 1] [--games master,immortal,amateur] [--reload-after 10]
 *   bun tests/review-speed.bench.ts --play 20 [--think 6] [--no-ahead]
 */
import { readFileSync } from 'node:fs';
import { devices, webkit, type Page } from '@playwright/test';

type Pgn = typeof import('#lib/chess/pgn.ts');
type Stores = typeof import('#lib/store/index.ts');
type Sessions = typeof import('#lib/game/session.svelte.ts');
type Deps = typeof import('#lib/game/browser.ts');
type Positions = typeof import('#lib/chess/position.ts');

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
	const at = args.indexOf(name);
	return at >= 0 ? args.splice(at, 2)[1]! : fallback;
};
const url = option('--url', 'http://localhost:5173');
const runs = Number(option('--runs', '1'));
const games = option('--games', 'master,immortal,amateur').split(',');
const reloadAfter = Number(option('--reload-after', '0'));
const playMoves = Number(option('--play', '0'));
const thinkS = Number(option('--think', '6'));
const ahead = !args.includes('--no-ahead');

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
page.on('console', (m) => m.type() === 'error' && console.error(`page: ${m.text()}`));
// The dev server may reload the page once while it optimizes dependencies on first load.
await page.goto(url, { waitUntil: 'networkidle' });
await page.goto(url, { waitUntil: 'networkidle' });

/**
 * Plays `moves` random moves against Pip, `thinkMs` before each, then resigns. Resolves with the
 * game's id, its positions, and how many of them have a stored full-depth evaluation.
 */
function playGame(page: Page, moves: number, thinkMs: number, ahead: boolean) {
	return page.evaluate(
		async ({ moves, thinkMs, ahead, template }) => {
			const load = (path: string) => import(/* @vite-ignore */ path);
			const { GameSession } = (await load('/src/lib/game/session.svelte.ts')) as Sessions;
			const { browserDeps } = (await load('/src/lib/game/browser.ts')) as Deps;
			const { openStore } = (await load('/src/lib/store/index.ts')) as Stores;
			const { legalMoves } = (await load('/src/lib/chess/position.ts')) as Positions;
			const store = await openStore();
			const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
			const id = `bench-play-${Date.now()}`;
			const record = {
				...template,
				id,
				moves: [],
				clocks: [],
				result: null,
				createdAt: Date.now(),
				updatedAt: Date.now(),
				black: { kind: 'bot', botId: 'pip', name: 'Pip', rating: 250 },
				// A rated game: no assist, and so no coach to pause it.
				assists: Object.fromEntries(Object.keys(template.assists).map((key) => [key, false]))
			};
			const deps = browserDeps((game) => store.games.put(game), ahead ? store : null);
			const session = new GameSession(record, { ...deps, sound: () => undefined });
			session.start();
			let seed = 7;
			const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
			// Read afresh after each wait, which the session's own moves change.
			const phase = (): string => session.phase.kind;
			for (let n = 0; n < moves && phase() !== 'over'; n++) {
				while (phase() !== 'human' && phase() !== 'over') await sleep(50);
				if (phase() === 'over') break;
				await sleep(thinkMs);
				const legal = legalMoves(session.liveFen);
				session.move(legal[Math.floor(random() * legal.length)]!);
			}
			while (phase() === 'bot') await sleep(50);
			if (phase() !== 'over') session.resign();
			const positions = session.record.moves.length + 1;
			session.dispose();
			await sleep(500);
			const analysis = await store.analyses.get(id as never);
			const stored = analysis?.evals.filter((e) => e !== null).length ?? 0;
			return { id, positions, stored };
		},
		{ moves, thinkMs, ahead, template: TEMPLATE }
	);
}

const s = (ms: number | undefined) => (ms === undefined ? '–' : `${(ms / 1000).toFixed(1)} s`);
for (let run = 0; playMoves > 0 && run < runs; run++) {
	const game = await playGame(page, playMoves, thinkS * 1000, ahead);
	await page.goto(`${url}/review/${game.id}`);
	const at = await marks(page);
	console.log(
		`play ${ahead ? 'ahead' : 'no ahead'} think ${thinkS} s run ${run + 1}: ` +
			`${game.positions - game.stored} of ${game.positions} positions left at the end, ` +
			`then figures ${s(at.figures)}, final ${s(at.final)}`
	);
}
for (const name of playMoves > 0 ? [] : games) {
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
