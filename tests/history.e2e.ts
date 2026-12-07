import { expect, test, type Page } from '@playwright/test';
import { botReplies, botTile, dealt, moves, open, play, resign, settled } from './app.ts';

/**
 * The browser's history holds the screens the player sees, one entry each, however many games
 * or puzzles they play: a rematch or another puzzle takes the place of the last, a screen
 * already in the history is gone back to, and Back from any screen lands on its parent.
 */
test.use({ serviceWorkers: 'block' });

const entries = (page: Page) => page.evaluate(() => history.length);

/** Goes back one entry through the browser's history and waits for the screen to land. */
async function back(page: Page) {
	await page.evaluate(() => history.back());
	await settled(page);
}

/** Taps a visible link or button by its name. */
const press = (page: Page, role: 'link' | 'button', name: string) =>
	page.getByRole(role, { name, exact: true }).filter({ visible: true }).first().click();

/** Waits for the game screen of a new game, its board in place. */
async function arrived(page: Page, after?: string) {
	await expect(page).toHaveURL(/\/play\/[^/?]+$/, { timeout: 15_000 });
	if (after) await expect(page).not.toHaveURL(after);
	await expect(page.locator('cg-board')).toBeVisible();
	await settled(page);
}

/** Starts a game against Pip from Play, through the options a phone pushes over the bots. */
async function startPip(page: Page) {
	await botTile(page, 'Pip').click();
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) {
		await choose.click();
		await settled(page);
	}
	await page.getByRole('button', { name: 'Play Pip' }).click();
	await arrived(page);
}

/** Plays the two moves a game needs before it can be resigned, then resigns it. */
async function resignGame(page: Page) {
	const black = (await page.locator('.cg-wrap.orientation-black').count()) > 0;
	if (black) {
		await botReplies(page, 0);
		await play(page, 'g8f6');
	} else {
		await play(page, 'g1f3');
		await botReplies(page, 1);
	}
	await expect(moves(page)).toHaveCount(2);
	await resign(page);
	await expect(page.getByRole('dialog', { name: /won/ })).toBeVisible();
}

/** Opens Home, then Play from it, and starts a game against Pip. */
async function fromHome(page: Page) {
	await open(page, 'home');
	await settled(page);
	const start = await entries(page);
	await press(page, 'link', 'Play');
	await expect(page).toHaveURL(/\/play$/);
	await settled(page);
	await startPip(page);
	return start;
}

test('three rematches and a new bot leave Home, Play and the game, and Back walks them', async ({
	page
}) => {
	test.setTimeout(180_000);
	const start = await fromHome(page);
	expect(await entries(page)).toBe(start + 2);
	for (let i = 0; i < 3; i++) {
		await resignGame(page);
		const finished = page.url();
		await page.getByRole('dialog').getByRole('button', { name: 'Rematch' }).click();
		await arrived(page, finished);
		expect(await entries(page)).toBe(start + 2);
	}
	await resignGame(page);
	await page.getByRole('dialog').getByRole('link', { name: 'New bot' }).click();
	await expect(page).toHaveURL(/\/play(\?.*)?$/);
	await settled(page);
	await startPip(page);
	expect(await entries(page)).toBe(start + 2);

	await back(page);
	await expect(page).toHaveURL(/\/play(\?[^/]*)?$/);
	await back(page);
	await expect(page).toHaveURL(/\/$/);
});

test('a game review, Back to the game and a rematch leave Home, Play and the game', async ({
	page
}) => {
	test.setTimeout(120_000);
	const start = await fromHome(page);
	await resignGame(page);
	await page.getByRole('dialog').getByRole('link', { name: 'Game review' }).click();
	await expect(page).toHaveURL(/\/review\//);
	await settled(page);
	expect(await entries(page)).toBe(start + 3);

	await back(page);
	await expect(page).toHaveURL(/\/play\/[^/?]+$/);
	const finished = page.url();
	await press(page, 'button', 'Rematch');
	await arrived(page, finished);

	await back(page);
	await expect(page).toHaveURL(/\/play(\?[^/]*)?$/);
	await back(page);
	await expect(page).toHaveURL(/\/$/);
});

test('ten puzzles in a row, one analysed, leave Puzzles and the solver', async ({ page }) => {
	test.setTimeout(180_000);
	await open(page, 'puzzles');
	await settled(page);
	const start = await entries(page);
	await press(page, 'link', 'Solve puzzles');
	await expect(page).toHaveURL(/\/puzzles\/solve/);
	for (let i = 0; i < 10; i++) {
		const { id } = await dealt(page);
		await page.getByRole('button', { name: 'Solution' }).filter({ visible: true }).first().click();
		await expect(page.getByText('Solution shown')).toBeVisible();
		if (i === 4) {
			await press(page, 'link', 'Analyse');
			await expect(page).toHaveURL(/\/puzzles\/analysis/);
			await settled(page);
			await back(page);
			await expect(page).toHaveURL(new RegExp(`puzzle=${id}`));
		}
		await page.getByRole('button', { name: 'Next puzzle' }).click();
		await expect(page.locator(`[data-puzzle="${id}"]`)).toHaveCount(0);
	}
	expect(await entries(page)).toBeLessThanOrEqual(start + 2);

	await back(page);
	await expect(page).toHaveURL(/\/puzzles$/);
});

test('a tab from a screen pushed over another shows that tab alone', async ({ page, isMobile }) => {
	test.skip(isMobile, 'a phone hides its tabs under a pushed screen');
	await open(page, 'home');
	await settled(page);
	const start = await entries(page);
	await press(page, 'link', 'Play');
	await expect(page).toHaveURL(/\/play$/);
	await settled(page);
	// How the screen moves, on every animation frame, through the step back past Home.
	await page.evaluate(() => {
		const seen = new Set<string>();
		(window as unknown as { seen: Set<string> }).seen = seen;
		const look = () => {
			seen.add(document.documentElement.dataset.navigation ?? '');
			requestAnimationFrame(look);
		};
		look();
	});
	await page.locator('.side-full').getByRole('link', { name: 'Puzzles' }).click();
	await expect(page).toHaveURL(/\/puzzles$/);
	await settled(page);
	expect(await entries(page)).toBe(start + 1);
	const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
	expect(seen.filter(Boolean)).toEqual(['fade']);
	await page.evaluate(() => history.back());
	await expect(page).toHaveURL('about:blank');
});

test.describe('Back in the nav bar', () => {
	test.skip(({ isMobile }) => !isMobile, 'a phone shows the nav bar');

	const navBack = async (page: Page) => {
		await page.locator('header.navbar').getByRole('button', { name: 'Back' }).click();
		await settled(page);
	};

	test('after a reload steps back through the same entries', async ({ page }) => {
		const start = await fromHome(page);
		// A game is kept once it has a move.
		await play(page, 'g1f3');
		await page.reload();
		await expect(page.locator('cg-board')).toBeVisible();
		await navBack(page);
		await expect(page).toHaveURL(/\/play(\?[^/]*)?$/);
		await navBack(page);
		await expect(page).toHaveURL(/\/$/);
		expect(await entries(page)).toBe(start + 2);
	});

	test('on the entry the app opened on puts the parent in its place', async ({ page }) => {
		await fromHome(page);
		await play(page, 'g1f3');
		const game = page.url();
		await open(page, 'more');
		await page.goto(game);
		await expect(page.locator('cg-board')).toBeVisible();
		await settled(page);
		const opened = await entries(page);
		await navBack(page);
		await expect(page).toHaveURL(/\/play$/);
		await navBack(page);
		await expect(page).toHaveURL(/\/$/);
		expect(await entries(page)).toBe(opened);
	});
});

/**
 * Steps `delta` entries through the history as a swipe from the screen's edge does, which the
 * browser animates itself and tells the page of, and waits for the screen to land.
 */
async function swipeThrough(page: Page, delta: -1 | 1) {
	await page.evaluate((delta) => {
		const own = window as unknown as { native?: PropertyDescriptor };
		own.native = Object.getOwnPropertyDescriptor(PopStateEvent.prototype, 'hasUAVisualTransition');
		Object.defineProperty(PopStateEvent.prototype, 'hasUAVisualTransition', {
			configurable: true,
			get: () => true
		});
		history.go(delta);
	}, delta);
	await settled(page);
	await page.evaluate(() => {
		const { native } = window as unknown as { native?: PropertyDescriptor };
		if (native) Object.defineProperty(PopStateEvent.prototype, 'hasUAVisualTransition', native);
	});
}

test('swipes back and forward from a game after rematches walk Home, Play and the game', async ({
	page,
	isMobile
}) => {
	test.setTimeout(120_000);
	const start = await fromHome(page);
	for (let i = 0; i < 2; i++) {
		await resignGame(page);
		const finished = page.url();
		await page.getByRole('dialog').getByRole('button', { name: 'Rematch' }).click();
		await arrived(page, finished);
	}
	const game = page.url();
	await swipeThrough(page, -1);
	await expect(page).toHaveURL(/\/play(\?[^/]*)?$/);
	await swipeThrough(page, -1);
	await expect(page).toHaveURL(/\/$/);
	await swipeThrough(page, 1);
	await expect(page).toHaveURL(/\/play(\?[^/]*)?$/);
	await swipeThrough(page, 1);
	await expect(page).toHaveURL(game);
	expect(await entries(page)).toBe(start + 2);
	if (!isMobile) return;
	// Back in the nav bar of the screen a swipe landed on walks the same entries.
	const navBack = page.locator('header.navbar').getByRole('button', { name: 'Back' });
	await navBack.click();
	await expect(page).toHaveURL(/\/play(\?[^/]*)?$/);
	await settled(page);
	await navBack.click();
	await expect(page).toHaveURL(/\/$/);
	expect(await entries(page)).toBe(start + 2);
});
