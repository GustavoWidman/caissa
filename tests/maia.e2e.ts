import { expect, test, type Page } from '@playwright/test';

/** The model and onnxruntime's WebAssembly: about 13 MB compressed that only these games need. */
const LAZY = /\/maia\/maia3-5m\.onnx$|ort-wasm-simd-threaded[^/]*\.wasm$/;
const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3', 'f3g1', 'c3b1'];

async function point(page: Page, square: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const size = box.width / 8;
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	return { x: box.x + (file + 0.5) * size, y: box.y + (7 - rank + 0.5) * size };
}

async function drag(page: Page, uci: string) {
	const a = await point(page, uci.slice(0, 2));
	const b = await point(page, uci.slice(2, 4));
	await page.mouse.move(a.x, a.y);
	await page.mouse.down();
	for (let i = 1; i <= 8; i++) {
		await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
		await page.waitForTimeout(16);
	}
	await page.mouse.up();
}

const moveCount = (page: Page) => page.locator('.move-list button.move').count();

test('the Maia model loads for a game against a Maia bot, and not before', async ({ page }) => {
	const fetched: string[] = [];
	const errors: string[] = [];
	page.on('request', (request) => {
		if (LAZY.test(request.url())) fetched.push(request.url());
	});
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});

	await page.goto('/');
	// Give the service worker its first install, which precaches everything else.
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
			timeout: 30_000
		})
		.toBe(true);
	const precached = await page.evaluate(async () => {
		const paths: string[] = [];
		for (const name of await caches.keys())
			for (const request of await (await caches.open(name)).keys()) paths.push(request.url);
		return paths;
	});
	expect(precached.length).toBeGreaterThan(10);
	expect(precached.filter((url) => LAZY.test(url))).toEqual([]);
	await page.goto('/play');
	await page.getByRole('radio', { name: /^Otto\b/ }).click();
	expect(fetched).toEqual([]);

	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: 'White' }).click();
	await page.getByRole('button', { name: 'Play Otto' }).click();
	await expect(page.locator('cg-board')).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');

	// Otto plays its first moves from the book; Maia takes over after them.
	for (let i = 0; i < KNIGHT_SHUFFLE.length && !fetched.length; i++) {
		const before = await moveCount(page);
		await drag(page, KNIGHT_SHUFFLE[i]!);
		await expect
			.poll(() => moveCount(page), { timeout: 20_000 })
			.toBeGreaterThanOrEqual(before + 2);
	}
	await expect.poll(() => fetched.length).toBeGreaterThanOrEqual(2);
	const before = await moveCount(page);
	await drag(page, 'a2a3');
	await expect.poll(() => moveCount(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(before + 2);
	// A bot whose Maia fails to load logs the failure and plays from the engine instead.
	expect(errors.filter((e) => /maia/i.test(e))).toEqual([]);
});

test.describe('a Maia that fails to load', () => {
	// Without the service worker, the browser's own requests for Maia's files reach the route.
	test.use({ serviceWorkers: 'block' });

	test('leaves its bot playing from Stockfish, and says so', async ({ page, context }) => {
		await context.route('**/maia/**', (route) => route.abort());
		await page.goto('/more/data');
		await page.locator('input[type=file]').setInputFiles('tests/fixtures/brilliant-live.json');
		await expect(page.getByText('Imported 1 game.')).toBeVisible();
		await page.goto('/play/e2e-brilliant-live');
		await expect(page.locator('cg-board')).toBeVisible();
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
		const badge = page.getByRole('button', { name: 'Stockfish' });
		await expect(badge).toHaveCount(0);

		// Bram, a Maia bot, answers once the coach lets the blunder stand.
		await drag(page, 'd5a2');
		await page.getByRole('button', { name: 'Continue' }).click();
		await expect(page.locator('.move-list button.move')).toHaveCount(2, { timeout: 20_000 });
		await expect(badge).toBeVisible();
		await badge.click();
		await expect(page.getByRole('dialog', { name: 'Maia didn’t load' })).toBeVisible();
	});
});
