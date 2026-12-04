import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * The review's two steps, its summary and its moves, and the way between them. The game's
 * analysis is stored with it, as a finished analysis leaves it, so nothing waits for the engine.
 */

const ANALYSIS = JSON.parse(readFileSync('tests/fixtures/review-game-analysis.json', 'utf8'));
const REVIEW = '/review/e2e-review-game';

/** Imports the game and, unless told otherwise, stores its finished analysis. */
async function importGame(page: Page, { analysed = true } = {}) {
	await page.goto('/more/data');
	await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
	await expect(page.getByText('Imported 1 game.')).toBeVisible();
	if (!analysed) return;
	await page.evaluate(
		(analysis) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('caissa');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const tx = open.result.transaction('analyses', 'readwrite');
					tx.objectStore('analyses').put(analysis);
					tx.oncomplete = () => resolve();
					tx.onerror = () => reject(tx.error);
				};
			}),
		ANALYSIS
	);
}

/** Opens the review on its summary, once the analysis is in. */
async function openSummary(page: Page) {
	await page.goto(REVIEW);
	await expect(page.getByText(/key moments?$/)).toBeVisible();
}

/** Records the pieces chessground shows on every frame from now on, as a sorted list. */
async function watchPieces(page: Page) {
	await page.evaluate(() => {
		const frames: string[] = [];
		(window as unknown as { pieceFrames: string[] }).pieceFrames = frames;
		const tick = () => {
			frames.push(
				[...document.querySelectorAll('cg-board piece:not(.fading)')]
					.map((el) => `${(el as HTMLElement & { cgKey?: string }).cgKey}${el.className}`)
					.sort()
					.join()
			);
			if (frames.length < 600) requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	return () => page.evaluate(() => (window as unknown as { pieceFrames: string[] }).pieceFrames);
}

test.use({ serviceWorkers: 'block' });

test('the board of the moves step has its pieces drawn in its first frame', async ({ page }) => {
	// A first visit's network: every piece image takes a while to arrive.
	await page.route('**/pieces/**', async (route) => {
		await new Promise((done) => setTimeout(done, 1500));
		await route.continue();
	});
	await importGame(page);
	await openSummary(page);
	await page.waitForTimeout(2000);
	await page.getByRole('button', { name: 'Start review' }).click();
	await expect(page.locator('cg-board piece').first()).toBeAttached();
	const missing = await page.evaluate(() => {
		const arrived = new Set(
			performance
				.getEntriesByType('resource')
				.filter((e) => (e as PerformanceResourceTiming).responseEnd > 0)
				.map((e) => e.name)
		);
		const shown = [...document.querySelectorAll('cg-board piece')].map(
			(el) => getComputedStyle(el).backgroundImage.match(/url\("(.+)"\)/)![1]!
		);
		return [...new Set(shown)].filter((url) => !arrived.has(url));
	});
	expect(missing).toEqual([]);
});
