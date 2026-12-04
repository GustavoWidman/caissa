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

/**
 * Records, on every frame from the next page load on, the pieces chessground shows as a sorted
 * list, and whether a replay runs. Read with `framesOf`.
 */
async function recordFrames(page: Page) {
	await page.addInitScript(() => {
		const frames: { pieces: string; replaying: boolean }[] = [];
		(window as unknown as { boardFrames: typeof frames }).boardFrames = frames;
		const tick = () => {
			const pieces = [...document.querySelectorAll('cg-board piece:not(.fading)')]
				.map((el) => `${(el as HTMLElement & { cgKey?: string }).cgKey}${el.className}`)
				.map((piece) => piece.replace(' anim', ''))
				.sort()
				.join();
			const replaying = !!document.querySelector('.board-frame.replaying');
			if (pieces) frames.push({ pieces, replaying });
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
}

/** The frames recorded since `from`, and clears them. */
function framesOf(page: Page) {
	return page.evaluate(() => {
		const frames = (window as unknown as { boardFrames: { pieces: string; replaying: boolean }[] })
			.boardFrames;
		return frames.splice(0, frames.length);
	});
}

/** Whether `region` of the review shows all it holds, with nothing to scroll inside it. */
function fits(page: Page, selector: string) {
	return page.evaluate((selector) => {
		const el = document.querySelector(selector) as HTMLElement;
		return el.scrollHeight <= el.clientHeight + 1;
	}, selector);
}

/** Whether every part of `locator` lies inside the viewport and inside `area`. */
async function inside(page: Page, locator: ReturnType<Page['locator']>, area: string) {
	const box = (await locator.boundingBox())!;
	const outer = (await page.locator(area).boundingBox())!;
	const view = page.viewportSize()!;
	return (
		box.y >= outer.y - 0.5 &&
		box.y + box.height <= outer.y + outer.height + 0.5 &&
		box.y + box.height <= view.height + 0.5
	);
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

test('a reload of the moves step shows its position from the first frame, with no replay', async ({
	page
}) => {
	await importGame(page);
	await recordFrames(page);
	await page.goto(`${REVIEW}?step=moves`);
	await expect(page.locator('.coach')).toBeVisible();
	await page.waitForTimeout(1200);
	const frames = await framesOf(page);
	expect(frames.length).toBeGreaterThan(0);
	expect(new Set(frames.map((f) => f.pieces)).size).toBe(1);

	await page.reload();
	await expect(page.locator('.coach')).toBeVisible();
	await page.waitForTimeout(1200);
	expect(new Set((await framesOf(page)).map((f) => f.pieces)).size).toBe(1);
});

test('the summary shows the start, and the review steps from it to the first move', async ({
	page
}) => {
	await importGame(page);
	await recordFrames(page);
	await openSummary(page);
	if (page.viewportSize()!.width >= 760) {
		await page.waitForTimeout(800);
		const seen = new Set((await framesOf(page)).map((f) => f.pieces));
		expect(seen.size).toBe(1);
		// Every piece on its starting square, on the first two ranks of either side.
		const squares = [...seen][0]!.split(',').map((piece) => piece.slice(0, 2));
		expect(squares).toHaveLength(32);
		expect(squares.every((square) => '1278'.includes(square[1]!))).toBe(true);
	}
	await page.getByRole('button', { name: 'Start review' }).click();
	await expect(page).toHaveURL(/step=moves/);
	await page.waitForTimeout(1200);
	const frames = await framesOf(page);
	expect(frames.some((f) => f.replaying)).toBe(false);
	// The start and the first move, nothing else.
	expect(new Set(frames.map((f) => f.pieces)).size).toBeLessThanOrEqual(2);
});

test('a jump across the game goes straight there, while a step plays its move', async ({
	page,
	isMobile
}) => {
	await importGame(page);
	await recordFrames(page);
	await openSummary(page);
	await page.getByRole('button', { name: 'Start review' }).click();
	await expect(page).toHaveURL(/step=moves/);
	await page.waitForTimeout(600);
	await framesOf(page);
	for (const name of ['End', 'Start', 'Next mistake']) {
		await page.getByRole('button', { name, exact: true }).click();
		await page.waitForTimeout(700);
		const frames = await framesOf(page);
		expect(
			frames.some((f) => f.replaying),
			name
		).toBe(false);
		// Where it was, where it goes, and at most one frame of the pieces on their way.
		expect(new Set(frames.map((f) => f.pieces)).size, name).toBeLessThanOrEqual(3);
	}
	if (!isMobile) {
		const graph = page.getByRole('slider', { name: 'Evaluation graph' });
		const box = (await graph.boundingBox())!;
		await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
		await page.waitForTimeout(700);
		expect((await framesOf(page)).some((f) => f.replaying)).toBe(false);
	}
});

test('Start review waits for the analysis, with how far it is over it', async ({ page }) => {
	test.setTimeout(240_000);
	await importGame(page, { analysed: false });
	await page.goto(REVIEW);
	// Part of the game is analysed: enough for figures, not yet for the review.
	await expect(page.getByRole('status')).toHaveText(/^Analysing [1-9]\d?%$/, { timeout: 60_000 });
	const start = page.getByRole('button', { name: 'Start review' });
	await expect(start).toBeDisabled();
	const before = await start.boundingBox();
	await expect(page.getByRole('status')).toHaveCount(0, { timeout: 180_000 });
	await expect(start).toBeEnabled();
	expect(await start.boundingBox()).toEqual(before);
});

test.describe('the summary shows in full, with nothing to scroll', () => {
	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 1280, height: 800 },
		{ width: 1024, height: 768 },
		{ width: 760, height: 900 },
		{ width: 390, height: 844 },
		{ width: 375, height: 667 }
	])
		test(`at ${viewport.width}×${viewport.height}`, async ({ page, isMobile }) => {
			test.skip(isMobile !== viewport.width < 760, 'another form');
			await page.setViewportSize(viewport);
			await importGame(page);
			await openSummary(page);
			await page.waitForTimeout(500);
			expect(await fits(page, '.summary-pane')).toBe(true);
			const area = isMobile ? '[data-region="message"]' : '[data-region="side"]';
			if (isMobile) expect(await fits(page, area)).toBe(true);
			for (const row of ['Blunder', 'Game rating'])
				expect(await inside(page, page.getByRole('rowheader', { name: row }), area), row).toBe(
					true
				);
			expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
				true
			);
		});
});

test.describe('on a small phone', () => {
	test.use({ viewport: { width: 375, height: 667 } });

	test('the coach and its buttons show in full, with nothing to scroll', async ({
		page,
		isMobile
	}) => {
		test.skip(!isMobile, 'a phone');
		await importGame(page);
		await openSummary(page);
		await page.getByRole('button', { name: 'Start review' }).click();
		const coach = page.locator('.coach');
		const retry = page.getByRole('button', { name: 'Retry' });
		for (let i = 0; i < 10 && !(await retry.isVisible()); i++) {
			const before = await coach.innerText();
			await page.getByRole('button', { name: 'Next mistake' }).click();
			await expect(coach).not.toHaveText(before);
		}
		await page.waitForTimeout(500);
		expect(await fits(page, '[data-region="message"]')).toBe(true);
		expect(await inside(page, retry, '[data-region="message"]')).toBe(true);
		await retry.click();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await page.waitForTimeout(500);
		expect(await fits(page, '[data-region="message"]')).toBe(true);
		expect(await inside(page, retry, '[data-region="message"]')).toBe(true);
	});
});

test.describe('on a wider screen', () => {
	test.skip(({ isMobile }) => isMobile, 'a wider screen');

	test('Back leads from the moves to the summary, and from the summary to the games', async ({
		page
	}) => {
		await importGame(page);
		await page.goto('/games');
		await page.getByRole('link', { name: 'Review', exact: true }).click();
		await expect(page.getByText(/key moments?$/)).toBeVisible();
		await page.getByRole('button', { name: 'Start review' }).click();
		await expect(page).toHaveURL(/step=moves/);
		const back = page.locator('[data-region="side"]').getByRole('button', { name: 'Back' });
		await back.click();
		await expect(page).toHaveURL(/\/review\/e2e-review-game$/);
		await expect(page.getByRole('button', { name: 'Start review' })).toBeVisible();
		await back.click();
		await expect(page).toHaveURL(/\/games$/);
	});

	test('a review opened from a link goes Back to the games', async ({ page }) => {
		await importGame(page);
		await page.goto(`${REVIEW}?step=moves`);
		await page.locator('[data-region="side"]').getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/review\/e2e-review-game$/);
	});

	test('the head of the card keeps every button in reach at every width', async ({ page }) => {
		await importGame(page);
		for (const width of [760, 900, 1024, 1199, 1280, 1440]) {
			await page.setViewportSize({ width, height: 900 });
			await openSummary(page);
			const head = page.locator('[data-region="side"] header');
			expect(await head.evaluate((el) => el.scrollWidth <= el.clientWidth), `${width}`).toBe(true);
			const more = head.getByRole('button', { name: 'More' });
			expect(await inside(page, more, '[data-region="side"] header'), `${width}`).toBe(true);
			await more.click();
			await expect(page.getByRole('button', { name: 'Download PGN' })).toBeVisible();
			await page.keyboard.press('Escape');
		}
	});

	test('the board keeps its size where the sidebar takes over from the rail', async ({ page }) => {
		await importGame(page);
		const sizes: number[] = [];
		for (const width of [1100, 1199, 1200, 1210]) {
			await page.setViewportSize({ width, height: 900 });
			await openSummary(page);
			sizes.push((await page.locator('cg-board').boundingBox())!.width);
		}
		for (let i = 1; i < sizes.length; i++)
			expect(Math.abs(sizes[i]! - sizes[i - 1]!), `${sizes}`).toBeLessThan(12);
	});

	test('the board fades out with the review on the way back to the games', async ({ page }) => {
		await importGame(page);
		await page.goto('/games');
		await page.getByRole('link', { name: 'Review', exact: true }).click();
		await expect(page.getByText(/key moments?$/)).toBeVisible();
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
		// Halfway through the way back, the board leaving is mostly gone.
		const opacity = await page.evaluate(
			() =>
				new Promise<number>((resolve) => {
					history.back();
					const look = () => {
						const leaving = document
							.getAnimations()
							.filter(
								(a) =>
									(a.effect as KeyframeEffect | null)?.pseudoElement ===
									'::view-transition-old(board)'
							);
						if (!leaving.length) return requestAnimationFrame(look);
						for (const a of document.getAnimations()) {
							a.pause();
							a.currentTime = Number(a.effect!.getComputedTiming().duration) / 2;
						}
						resolve(
							Number(
								getComputedStyle(document.documentElement, '::view-transition-old(board)').opacity
							)
						);
						for (const a of document.getAnimations()) a.play();
					};
					look();
				})
		);
		expect(opacity).toBeLessThan(0.4);
	});
});

test.describe('the evaluation graph', () => {
	test.skip(({ isMobile }) => isMobile, 'a pointer');

	test('fades its curve in where it first draws', async ({ page }) => {
		await importGame(page);
		await page.goto(REVIEW);
		const curve = page.getByRole('slider', { name: 'Evaluation graph' }).locator('path');
		await expect(curve).toBeAttached();
		// An animation from nothing plays as the curve first draws.
		const fade = await curve.evaluate((el) => getComputedStyle(el).animationName);
		expect(fade).not.toBe('none');
	});

	test('marks where the pointer is on the curve', async ({ page }) => {
		await importGame(page);
		await openSummary(page);
		const graph = page.getByRole('slider', { name: 'Evaluation graph' });
		const box = (await graph.boundingBox())!;
		await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
		await expect(graph.locator('.cross')).toBeAttached();
		await expect(graph.locator('.spot')).toBeVisible();
		await expect(graph.locator('.tip')).toHaveText(/\d/);
	});
});
