import { expect, test, type Page } from '@playwright/test';
import { importGame, loadPosition, openReview, settled, storeAnalysis } from './app.ts';

/** Holding a step button steps on through the moves, as chess.com's arrows do. */
test.use({ serviceWorkers: 'block' });

/** The ply on the board, as the move list marks it: 0 with no move marked. */
const plyOf = (page: Page) =>
	page.evaluate(() =>
		Number(document.querySelector('.move-list .move.current')?.getAttribute('data-ply') ?? 0)
	);

/** Holds `button` down for `ms`, then lets it go. */
async function hold(page: Page, name: string, ms: number) {
	const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.waitForTimeout(ms);
	await page.mouse.up();
}

test('a held step button steps on until let go, and a click steps once', async ({ page }) => {
	await importGame(page);
	await storeAnalysis(page);
	await openReview(page);
	await expect(page.getByText(/key moments?$/)).toBeVisible();
	await page.getByRole('button', { name: 'Start review' }).click();
	await settled(page);
	await expect(page.getByRole('button', { name: 'Next move', exact: true })).toBeEnabled();
	const start = await plyOf(page);

	// 400 ms, then one step each 100 ms: some seven steps in a second.
	await hold(page, 'Next move', 1000);
	await page.waitForTimeout(300);
	const held = await plyOf(page);
	expect(held - start).toBeGreaterThanOrEqual(4);
	expect(held - start).toBeLessThanOrEqual(9);

	await page.getByRole('button', { name: 'Next move', exact: true }).click();
	await expect.poll(() => plyOf(page)).toBe(held + 1);

	await hold(page, 'Previous move', 700);
	await page.waitForTimeout(300);
	const back = await plyOf(page);
	expect(held + 1 - back).toBeGreaterThanOrEqual(2);
	expect(held + 1 - back).toBeLessThanOrEqual(5);
});

test('a short press is one step on the analysis board, and a long one many', async ({ page }) => {
	await loadPosition(page, '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6');
	await settled(page);
	const previous = page.getByRole('button', { name: 'Previous move', exact: true });
	const next = page.getByRole('button', { name: 'Next move', exact: true });
	await expect(previous).toBeDisabled();
	await hold(page, 'Next move', 150);
	await expect(previous).toBeEnabled();
	await page.waitForTimeout(300);
	// One step on: seven to go.
	await expect(next).toBeEnabled();
	await hold(page, 'Previous move', 150);
	await expect(previous).toBeDisabled();
	// Held, it steps on to the end, eight moves on, and stops there.
	await hold(page, 'Next move', 1400);
	await expect(next).toBeDisabled();
});
