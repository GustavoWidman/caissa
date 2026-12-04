import { expect, test } from '@playwright/test';
import { botTile, drag, importGame, installed, moves, open, openGame, settled } from './app.ts';

/** The model and onnxruntime's WebAssembly: about 13 MB compressed that only these games need. */
const LAZY = /\/maia\/maia3-5m\.onnx$|ort-wasm-simd-threaded[^/]*\.wasm$/;
const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3', 'f3g1', 'c3b1'];

test('the Maia model loads for a game against a Maia bot, and not before', async ({ page }) => {
	const fetched: string[] = [];
	const errors: string[] = [];
	page.on('request', (request) => {
		if (LAZY.test(request.url())) fetched.push(request.url());
	});
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});

	// Give the service worker its first install, which precaches everything else.
	await installed(page);
	const precached = await page.evaluate(async () => {
		const paths: string[] = [];
		for (const name of await caches.keys())
			for (const request of await (await caches.open(name)).keys()) paths.push(request.url);
		return paths;
	});
	expect(precached.length).toBeGreaterThan(10);
	expect(precached.filter((url) => LAZY.test(url))).toEqual([]);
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
