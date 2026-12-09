import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Worker } from '@playwright/test';
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { makeUci } from 'chessops/util';
import { drag, importGame, moves, openReview, settled, storeAnalysis } from './app.ts';

/**
 * The WebAssembly memory a session holds. Each engine and each Maia runs in a web worker of its
 * own with one WebAssembly memory, so the live workers count the memories. WebKit runs with
 * iOS's limits: iOS gives a page three "fast" memories, each a 4 GiB reservation, and its 16 GiB
 * of address space for memories has no room left for another 4 GiB beside three. Desktop WebKit
 * gets the same three, each made large enough that three leave less than 4 GiB free.
 */
const IOS_MEMORY = {
	__XPC_JSC_maxNumWasmFastMemories: '3',
	__XPC_JSC_wasmFastMemoryRedzonePages: String(16 * 16384)
};

test.use({
	serviceWorkers: 'block',
	launchOptions: { env: { ...process.env, ...IOS_MEMORY } }
});

/** The workers alive in `page`, kept up to date as they start and end. */
function liveWorkers(page: Page) {
	const live = new Set<Worker>();
	page.on('worker', (worker) => {
		live.add(worker);
		worker.on('close', () => live.delete(worker));
	});
	return live;
}

/** Goes to `path` as a link in the app does, without loading the page again. */
async function follow(page: Page, path: string) {
	await page.evaluate((path) => {
		const link = Object.assign(document.createElement('a'), { href: path });
		document.body.append(link);
		link.click();
		link.remove();
	}, path);
	await settled(page);
}

/** A legal move in `fen` that none of `scored` names, so judging it takes a search. */
function unscoredMove(fen: string, scored: readonly string[]): string {
	const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
	for (const [from, dests] of pos.allDests())
		for (const to of dests) {
			const uci = makeUci({ from, to });
			const castles = pos.board.king.has(from) && pos.board.rook.has(to);
			const promotes = pos.board.pawn.has(from) && (to >> 3 === 0 || to >> 3 === 7);
			if (!castles && !promotes && !scored.includes(uci)) return uci;
		}
	throw new Error(`every move in ${fen} is scored`);
}

/** Retries the first of the player's mistakes in the review with a move its analysis has no line for. */
async function retryWithSearch(page: Page) {
	const analysis = JSON.parse(readFileSync('tests/fixtures/review-game-analysis.json', 'utf8'));
	const game = JSON.parse(readFileSync('tests/fixtures/review-game.json', 'utf8')).games[0];
	await page.getByRole('button', { name: 'Start review' }).click();
	const retry = page.getByRole('button', { name: 'Retry' });
	for (let i = 0; i < 12 && !(await retry.isVisible()); i++)
		await page.getByRole('button', { name: 'Next mistake' }).click();
	const ply = Number(await page.locator('.move.current').first().getAttribute('data-ply'));
	await retry.click();
	await expect(page.getByText('Find a better move.')).toBeVisible();
	const before: { fen: string; lines: { pv: string[] }[] } = analysis.evals[ply - 1];
	const scored = [game.moves[ply - 1], ...before.lines.map((line) => line.pv[0]!)];
	await drag(page, unscoredMove(before.fen, scored));
	await expect(page.getByText(/You found the best move\.|Good move\.|Try again\./)).toBeVisible({
		timeout: 30_000
	});
}

test('engines end with their screens, and Maia loads beside a game’s engines', async ({
	page,
	browserName
}) => {
	test.setTimeout(240_000);
	const live = liveWorkers(page);
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	await importGame(page, 'tests/fixtures/brilliant-live.json');
	await importGame(page);
	await storeAnalysis(page);

	// A retry in a review searches its move on an engine of the review's own.
	await openReview(page);
	await expect(page.getByText(/key moments?$/)).toBeVisible();
	await retryWithSearch(page);
	expect(live.size).toBeGreaterThan(0);
	await follow(page, '/play');
	await expect.poll(() => live.size, { timeout: 10_000 }).toBe(0);

	// Two memories hold two of the three fast memories, as the memories of workers that just
	// ended do for a while after: WebKit gives a worker's memory back some time after it ends.
	await page.evaluate(() => {
		(window as unknown as { held: WebAssembly.Memory[] }).held = [
			new WebAssembly.Memory({ initial: 1 }),
			new WebAssembly.Memory({ initial: 1 })
		];
	});

	// Bram, a Maia bot, answers with Maia once the coach lets the blunder stand.
	await follow(page, '/play/e2e-brilliant-live');
	await expect(page.locator('cg-board')).toBeVisible();
	await drag(page, 'd5a2');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(moves(page)).toHaveCount(2, { timeout: 30_000 });
	// The bot's engine, the coach's and Maia.
	expect([...live].filter((w) => w.url().includes('/_app/immutable/workers/'))).toHaveLength(1);
	expect(live.size).toBeLessThanOrEqual(3);
	expect(errors.filter((e) => /maia/i.test(e))).toEqual([]);
	await expect(page.getByRole('button', { name: 'Stockfish' })).toHaveCount(0);

	await page.evaluate(() => delete (window as unknown as { held?: unknown }).held);
	await follow(page, '/');
	await expect.poll(() => live.size, { timeout: 10_000 }).toBe(0);

	// The limits held: three 4 GiB memories at most fit, as on iOS.
	if (browserName === 'webkit') {
		const made = await page.evaluate(() => {
			const kept: WebAssembly.Memory[] = [];
			try {
				for (let i = 0; i < 4; i++)
					kept.push(new WebAssembly.Memory({ initial: 1, maximum: 65536, shared: true }));
			} catch {
				// Out of memory, as iOS runs out.
			}
			return kept.length;
		});
		expect(made).toBeLessThan(4);
	}
});
