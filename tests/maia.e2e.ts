import { expect, test, type Worker } from '@playwright/test';
import {
	botTile,
	drag,
	importGame,
	installed,
	moves,
	open,
	openGame,
	safeMoves,
	settled,
	startBotGame
} from './app.ts';

/** The model and onnxruntime's WebAssembly: about 13 MB compressed that only these games need. */
const LAZY = /\/maia\/maia3-5m\.onnx$|ort-wasm-simd-threaded[^/]*\.wasm$/;
const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3', 'f3g1', 'c3b1'];

test('the Maia model is on the device once the app installs, and loads for a Maia bot only', async ({
	page
}) => {
	const fetched: string[] = [];
	const errors: string[] = [];
	page.on('request', (request) => {
		if (LAZY.test(request.url())) fetched.push(request.url());
	});
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});

	// The service worker's first install fetches them with everything else.
	await installed(page);
	const precached = await page.evaluate(async () => {
		const paths: string[] = [];
		for (const name of await caches.keys())
			for (const request of await (await caches.open(name)).keys()) paths.push(request.url);
		return paths;
	});
	expect(precached.length).toBeGreaterThan(10);
	expect(precached.filter((url) => LAZY.test(url))).toHaveLength(2);
	await open(page, 'play');
	await botTile(page, 'Otto').click();
	await expect(botTile(page, 'Otto')).toHaveAttribute('aria-checked', 'true');
	expect(fetched).toEqual([]);

	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: 'White' }).click();
	await page.getByRole('button', { name: 'Play Otto' }).click();
	await expect(page.locator('cg-board')).toBeVisible();
	await settled(page);

	// Otto plays its first moves from the book; Maia takes over after them.
	for (let i = 0; i < KNIGHT_SHUFFLE.length && !fetched.length; i++) {
		const before = await moves(page).count();
		await drag(page, KNIGHT_SHUFFLE[i]!);
		await expect
			.poll(() => moves(page).count(), { timeout: 20_000 })
			.toBeGreaterThanOrEqual(before + 2);
	}
	// Maia's files are asked for as its worker starts, which a busy machine slows.
	await expect.poll(() => fetched.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
	const before = await moves(page).count();
	await drag(page, 'a2a3');
	await expect
		.poll(() => moves(page).count(), { timeout: 20_000 })
		.toBeGreaterThanOrEqual(before + 2);
	// A bot whose Maia fails to load logs the failure and plays from the engine instead.
	expect(errors.filter((e) => /maia/i.test(e))).toEqual([]);
});

test('a game against a Maia bot runs at most two engines beside Maia, which stays up', async ({
	page
}) => {
	test.setTimeout(180_000);
	const engines = new Set<Worker>();
	let most = 0;
	let maia = false;
	page.on('worker', (worker) => {
		if (worker.url().includes('/_app/immutable/workers/')) maia = true;
		if (!worker.url().includes('/engine/stockfish')) return;
		engines.add(worker);
		most = Math.max(most, engines.size);
		worker.on('close', () => engines.delete(worker));
	});
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});

	// Friendly turns the coach and the evaluation bar on, which analyse on an engine of their own.
	await startBotGame(page, 'Saoirse', { colour: 'White', time: 'None', preset: 'Friendly' });
	const quiet = ['e2e3', 'g1f3', 'b1c3', 'f1e2', 'd2d3', 'c1d2', 'a2a3', 'h2h3', 'a1b1'];
	const proceed = page.getByRole('button', { name: 'Continue' });
	for (let reply = 0; reply < 6; reply++) {
		const before = await moves(page).count();
		const legal = await safeMoves(page);
		const uci = quiet.find((move) => legal.includes(move)) ?? legal[0]!;
		quiet.splice(quiet.indexOf(uci), 1);
		await drag(page, uci);
		await expect.poll(() => moves(page).count()).toBe(before + 1);
		// The coach may stop the game on a poor move; the bot answers once it goes on.
		await expect
			.poll(
				async () => {
					if (await proceed.isVisible())
						await proceed.click({ timeout: 1_000 }).catch(() => undefined);
					return moves(page).count();
				},
				{ timeout: 30_000 }
			)
			.toBeGreaterThanOrEqual(before + 2);
		// The player thinks, and the review analyses meanwhile.
		await page.waitForTimeout(1_000);
	}
	expect(maia).toBe(true);
	expect(most).toBeLessThanOrEqual(2);
	await expect(page.getByRole('button', { name: 'Stockfish' })).toHaveCount(0);
	expect(errors.filter((e) => /maia/i.test(e))).toEqual([]);
});

test.describe('a Maia that fails to load', () => {
	// Without the service worker, the browser's own requests for Maia's files reach the route.
	test.use({ serviceWorkers: 'block' });

	test('leaves its bot playing from Stockfish, and says so', async ({ page, context }) => {
		await context.route('**/maia/**', (route) => route.abort());
		await importGame(page, 'tests/fixtures/brilliant-live.json');
		await openGame(page, 'e2e-brilliant-live');
		await expect(page.locator('cg-board')).toBeVisible();
		await settled(page);
		const badge = page.getByRole('button', { name: 'Stockfish' });
		await expect(badge).toHaveCount(0);

		// Bram, a Maia bot, answers once the coach lets the blunder stand.
		await drag(page, 'd5a2');
		await page.getByRole('button', { name: 'Continue' }).click();
		await expect(moves(page)).toHaveCount(2, { timeout: 20_000 });
		await expect(badge).toBeVisible();
		await badge.click();
		await expect(page.getByRole('dialog', { name: 'Maia didn’t load' })).toBeVisible();
	});
});
