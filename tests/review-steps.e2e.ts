import { expect, test, type Page } from '@playwright/test';
import { importGame, open, openReview, REVIEW_GAME_ID, settled, storeAnalysis } from './app.ts';

/**
 * The review's two steps, its summary and its moves, and the way between them. The game's
 * analysis is stored with it, as a finished analysis leaves it, so nothing waits for the engine.
 */

/** Imports the game with its finished analysis. */
async function importAnalysed(page: Page) {
	await importGame(page);
	await storeAnalysis(page);
}

/** Opens the review on its summary, once the analysis is in. */
async function openSummary(page: Page) {
	await openReview(page);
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

test('the first board of a visit has its pieces at hand when it comes in', async ({ page }) => {
	// The piece images are served to be checked again on every use, as the app's host serves
	// them, and each check takes a while; the board must not wait on one.
	let pressed = false;
	const late: string[] = [];
	await page.route('**/pieces/**', async (route) => {
		if (pressed) late.push(route.request().url());
		const response = await route.fetch();
		await new Promise((done) => setTimeout(done, pressed ? 1500 : 0));
		await route.fulfill({
			response,
			headers: { ...response.headers(), 'cache-control': 'no-cache' }
		});
	});
	await importAnalysed(page);
	// Launched on the games, as a person opens the app and picks a game to review.
	await open(page, 'games');
	await page.getByRole('link', { name: 'Review', exact: true }).click();
	await expect(page.getByText(/key moments?$/)).toBeVisible();
	await page.waitForTimeout(1000);
	pressed = true;
	await page.getByRole('button', { name: 'Start review' }).click();
	await expect(page.locator('cg-board piece').first()).toBeAttached();
	await page.waitForTimeout(500);
	expect(late).toEqual([]);
	// Its images are held by the page, where no check on the network can reach them.
	const images = await page
		.locator('.board-frame')
		.evaluate((el) =>
			['white', 'black'].flatMap((color) =>
				['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'].map((role) =>
					getComputedStyle(el).getPropertyValue(`--piece-${color}-${role}`)
				)
			)
		);
	for (const image of images) expect(image).toMatch(/^url\("blob:/);
});

test('a reload of the moves step shows its position from the first frame, with no replay', async ({
	page
}) => {
	await importAnalysed(page);
	await recordFrames(page);
	await openReview(page, REVIEW_GAME_ID, 'moves');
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
	await importAnalysed(page);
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
	await importAnalysed(page);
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

test('Start review waits for every position to have an evaluation, and the analysis refines on', async ({
	page
}) => {
	test.setTimeout(240_000);
	await importGame(page);
	// The engine's script waits, so no position has an evaluation until `release` runs.
	let release!: () => void;
	const held = new Promise<void>((done) => (release = done));
	await page.route('**/engine/stockfish-*', async (route) => {
		await held;
		await route.continue();
	});
	await openReview(page);
	const start = page.getByRole('button', { name: 'Start review' });
	await expect(page.getByRole('status')).toHaveText('Analysing 0%');
	await expect(start).toBeDisabled();
	await expect(page.getByLabel('You accuracy')).toHaveText('–');
	const before = await start.boundingBox();
	release();
	// Every position has an evaluation long before the full-depth pass is done.
	await expect(start).toBeEnabled({ timeout: 60_000 });
	await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(page.getByRole('status')).toHaveText(/^Analysing \d+%$/);
	expect(await start.boundingBox()).toEqual(before);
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
			await importAnalysed(page);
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

	test('the coach’s buttons show in full in the row under the moves, with nothing to scroll', async ({
		page,
		isMobile
	}) => {
		test.skip(!isMobile, 'a phone');
		await importAnalysed(page);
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
		expect(await fits(page, '[data-region="actions"]')).toBe(true);
		expect(await inside(page, retry, '[data-region="actions"]')).toBe(true);
		await retry.click();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await page.waitForTimeout(500);
		expect(await fits(page, '[data-region="actions"]')).toBe(true);
		expect(await inside(page, retry, '[data-region="actions"]')).toBe(true);
		expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
			true
		);
	});
});

test.describe('on a wider screen', () => {
	test.skip(({ isMobile }) => isMobile, 'a wider screen');

	test('Back leads from the moves to the summary, and from the summary to the games', async ({
		page
	}) => {
		await importAnalysed(page);
		await open(page, 'games');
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
		await importAnalysed(page);
		await openReview(page, REVIEW_GAME_ID, 'moves');
		await page.locator('[data-region="side"]').getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/review\/e2e-review-game$/);
	});

	test('the head of the card keeps every button in reach at every width', async ({ page }) => {
		await importAnalysed(page);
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
		await importAnalysed(page);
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
		await importAnalysed(page);
		await open(page, 'games');
		await page.getByRole('link', { name: 'Review', exact: true }).click();
		await expect(page.getByText(/key moments?$/)).toBeVisible();
		await settled(page);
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
		await importAnalysed(page);
		await openReview(page);
		const curve = page.getByRole('slider', { name: 'Evaluation graph' }).locator('path');
		await expect(curve).toBeAttached();
		// An animation from nothing plays as the curve first draws.
		const fade = await curve.evaluate((el) => getComputedStyle(el).animationName);
		expect(fade).not.toBe('none');
	});

	test('marks where the pointer is on the curve', async ({ page }) => {
		await importAnalysed(page);
		await openSummary(page);
		const graph = page.getByRole('slider', { name: 'Evaluation graph' });
		const box = (await graph.boundingBox())!;
		await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
		await expect(graph.locator('.cross')).toBeAttached();
		await expect(graph.locator('.spot')).toBeVisible();
		await expect(graph.locator('.tip')).toHaveText(/\d/);
	});
});

test('a new coach note waits for the last to fade, so the two never print over each other', async ({
	page
}) => {
	await importAnalysed(page);
	await openSummary(page);
	await page.getByRole('button', { name: 'Start review' }).click();
	await expect(page.locator('.coach')).toBeVisible();
	await page.waitForTimeout(600);
	await page.evaluate(() => {
		const frames: number[] = [];
		(window as unknown as { overlaps: number[] }).overlaps = frames;
		const tick = () => {
			const shown = [...document.querySelectorAll('.coach .swap > .content')].filter(
				(el) => Number(getComputedStyle(el).opacity) > 0.15
			);
			frames.push(shown.length);
			if (frames.length < 90) requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	await page.getByRole('button', { name: 'Next mistake' }).click();
	await page.waitForTimeout(1600);
	const frames = await page.evaluate(() => (window as unknown as { overlaps: number[] }).overlaps);
	expect(Math.max(...frames)).toBe(1);
});
