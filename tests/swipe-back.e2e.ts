import { expect, test, type Page } from '@playwright/test';
import {
	dealt,
	drag,
	homeScreenApp,
	importGame,
	lift,
	moves,
	open,
	openReview,
	openSolver,
	play,
	puzzleStage,
	seatFriends,
	settled,
	squareAt,
	startBotGame,
	storeAnalysis,
	swipe,
	wrongMove,
	type Point
} from './app.ts';

/**
 * The swipe back from the left edge of a pushed screen, which the home screen app draws itself,
 * as iOS draws its own in Safari.
 */
test.skip(({ isMobile }) => !isMobile, 'a swipe from the edge is a phone gesture');
test.use({ serviceWorkers: 'block' });

const Y = 400;
const EDGE: Point = { x: 6, y: Y };

/** Opens More › Appearance, pushed over More from its list. */
async function pushAppearance(page: Page) {
	await open(page, 'more');
	await page.getByRole('link', { name: /^Appearance/ }).click();
	await expect(page).toHaveURL(/\/more\/appearance$/);
	await expect(page.getByRole('heading', { name: 'Appearance' }).first()).toBeVisible();
	await settled(page);
}

/** How far right the picture of the screen the swipe moves is drawn, in CSS pixels. */
const shifted = (page: Page) =>
	page.evaluate(() => {
		const style = getComputedStyle(document.documentElement, '::view-transition-old(root)');
		const x = style.translate.split(' ')[0] || '0';
		return x.endsWith('%') ? (Number.parseFloat(x) * innerWidth) / 100 : Number.parseFloat(x);
	});

test.describe('in the home screen app', () => {
	test.beforeEach(({ page }) => homeScreenApp(page));

	test('a swipe past a third of the screen goes back', async ({ page }) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 220, y: Y }], { ms: 400 });
		await expect(page).toHaveURL(/\/more$/);
		await settled(page);
		await expect(page.getByRole('heading', { name: 'More' }).first()).toBeVisible();
	});

	test('the screen follows the finger over a shade, and stays put beneath', async ({ page }) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 126, y: Y }], { ms: 300, lift: false });
		await expect(page.locator('html')).toHaveAttribute('data-navigation', 'swipe');
		expect(Math.abs((await shifted(page)) - 120)).toBeLessThan(4);
		// Nothing has moved yet: the app is still on the screen, which shows only as the picture.
		await expect(page).toHaveURL(/\/more\/appearance$/);
		const beneath = await page.evaluate(
			() => getComputedStyle(document.documentElement, '::view-transition-new(root)').opacity
		);
		expect(beneath).toBe('0');
		// Held, then let go short of a third of the way: the screen slides back and stays.
		await page.waitForTimeout(200);
		await lift(page, { x: 126, y: Y });
		await settled(page);
		await expect(page).toHaveURL(/\/more\/appearance$/);
	});

	test('let go past a third, the slide back runs on from where the finger left it', async ({
		page
	}) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 226, y: Y }], { ms: 400, lift: false });
		await page.waitForTimeout(100);
		const frames = await page.evaluate(
			({ x, y }) =>
				new Promise<{ motion: string | undefined; x: number }[]>((done) => {
					const target = (window as unknown as { finger: Element }).finger;
					const event = new Event('touchend', { bubbles: true, cancelable: true });
					const touch = { identifier: 1, target, clientX: x, clientY: y, pageX: x, pageY: y };
					Object.defineProperties(event, {
						touches: { value: [] },
						targetTouches: { value: [] },
						changedTouches: { value: [touch] }
					});
					target.dispatchEvent(event);
					const out: { motion: string | undefined; x: number }[] = [];
					const frame = () => {
						const motion = document.documentElement.dataset.navigation;
						const old = getComputedStyle(document.documentElement, '::view-transition-old(root)');
						const at = old.translate.split(' ')[0] || '0';
						out.push({
							motion,
							x: at.endsWith('%')
								? (Number.parseFloat(at) * innerWidth) / 100
								: Number.parseFloat(at)
						});
						if (motion || out.length < 5) requestAnimationFrame(frame);
						else done(out);
					};
					requestAnimationFrame(frame);
				}),
			{ x: 226, y: Y }
		);
		await expect(page).toHaveURL(/\/more$/);
		// Drawn from its first frame, which waits for the screen beneath, on from the finger's 220
		// pixels to off the screen, never back towards the edge.
		const back = frames.filter((f) => f.motion === 'swipe-back' && Number.isFinite(f.x));
		expect(back.length).toBeGreaterThan(2);
		expect(back[0]!.x).toBeGreaterThanOrEqual(210);
		expect(back[0]!.x).toBeLessThan(240);
		for (const [i, { x }] of back.entries()) expect(x).toBeGreaterThanOrEqual(back[i - 1]?.x ?? 0);
	});

	test('a short, slow swipe slides back and stays', async ({ page }) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 90, y: Y }], { ms: 500 });
		await settled(page);
		await expect(page).toHaveURL(/\/more\/appearance$/);
		await expect(page.getByRole('heading', { name: 'Appearance' }).first()).toBeVisible();
		// The screen is the live one again, which takes taps.
		await page.getByRole('radio', { name: 'Dark' }).first().tap();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	});

	test('a short flick goes back', async ({ page }) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 80, y: Y }], { ms: 60 });
		await expect(page).toHaveURL(/\/more$/);
		await settled(page);
	});

	test('a press away from the edge, or straight down, scrolls and goes nowhere', async ({
		page
	}) => {
		await pushAppearance(page);
		await swipe(page, [
			{ x: 60, y: Y },
			{ x: 300, y: Y }
		]);
		await swipe(page, [EDGE, { x: 10, y: Y + 200 }]);
		await page.waitForTimeout(400);
		await expect(page).toHaveURL(/\/more\/appearance$/);
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	});

	test('a board under the finger keeps the press', async ({ page }) => {
		await startBotGame(page);
		const a1 = await squareAt(page, 'a1');
		const from = { x: Math.max(2, a1.x - 20), y: a1.y };
		await swipe(page, [from, { x: from.x + 200, y: from.y }]);
		await page.waitForTimeout(400);
		await expect(page).toHaveURL(/\/play\/[^/?]+$/);
	});
});

test('in Safari the swipe is left to the browser', async ({ page }) => {
	await page.setViewportSize({ width: 402, height: 812 });
	await pushAppearance(page);
	await swipe(page, [EDGE, { x: 220, y: Y }], { ms: 400 });
	await page.waitForTimeout(400);
	await expect(page).toHaveURL(/\/more\/appearance$/);
});

/**
 * A swipe let go short is a change of mind, which costs nothing: the screen is the very one it
 * was, with its state, its engines and its connection, on every screen that has any.
 */
test.describe('a swipe let go short leaves the screen as it was', () => {
	/** Says the page is a home screen app, as `homeScreenApp` does, for a page already open. */
	const asHomeScreenApp = (page: Page) =>
		page.evaluate(() =>
			Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true })
		);

	/** Where a finger at the left edge lands clear of the board, if the screen has one. */
	const edgeOf = (page: Page): Promise<Point> =>
		page.evaluate(() => {
			const board = document.querySelector('.board-frame')?.getBoundingClientRect();
			if (!board || board.bottom < 120 || board.top > innerHeight - 120) return { x: 6, y: 400 };
			const below = board.bottom + 24;
			return { x: 6, y: below < innerHeight - 24 ? below : Math.max(80, board.top - 24) };
		});

	/**
	 * Swipes from the edge a quarter of the way across, holds, and lets go. The screen's own
	 * elements and the sockets it holds are the same ones afterwards, and none of its engines
	 * was stopped. A screen may still start an engine of its own accord while the finger moves.
	 */
	async function swipeShort(page: Page) {
		const url = page.url();
		await page.evaluate(() => {
			const w = window as unknown as Record<string, unknown>;
			const content = document.querySelector('main.content')!;
			w.kept = [content.firstElementChild, document.querySelector('cg-board')].filter(Boolean);
			const counts = { ended: 0, sockets: 0 };
			w.counts = counts;
			const W = window.Worker;
			const terminate = W.prototype.terminate;
			W.prototype.terminate = function (this: Worker) {
				counts.ended++;
				return terminate.call(this);
			};
			const S = window.WebSocket;
			window.WebSocket = class extends S {
				constructor(...args: ConstructorParameters<typeof WebSocket>) {
					super(...args);
					counts.sockets++;
				}
			};
		});
		const edge = await edgeOf(page);
		const to = { x: 106, y: edge.y };
		await swipe(page, [edge, to], { ms: 400, lift: false });
		await expect(page.locator('html')).toHaveAttribute('data-navigation', 'swipe');
		await page.waitForTimeout(150);
		await lift(page, to);
		await settled(page);
		expect(page.url()).toBe(url);
		const after = await page.evaluate(() => {
			const w = window as unknown as { kept: Element[]; counts: Record<string, number> };
			return { kept: w.kept.every((el) => el.isConnected), counts: w.counts };
		});
		expect(after).toEqual({ kept: true, counts: { ended: 0, sockets: 0 } });
	}

	test.beforeEach(({ page }) => homeScreenApp(page));

	test('a puzzle in progress', async ({ page }) => {
		await openSolver(page);
		const puzzle = await dealt(page);
		await swipeShort(page);
		await expect(puzzleStage(page)).toHaveAttribute('data-puzzle', puzzle.id);
		await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true');
		// Still the puzzle to solve: its first move is taken.
		await drag(page, puzzle.moves[1]!);
		await expect(page.getByRole('button', { name: 'Solution' })).toBeVisible();
	});

	test("the review's position", async ({ page }) => {
		await importGame(page);
		await storeAnalysis(page);
		await openReview(page);
		await page.getByRole('button', { name: 'Start review' }).click();
		await settled(page);
		const next = page.getByRole('button', { name: 'Next move', exact: true });
		for (let i = 0; i < 4; i++) await next.click();
		const current = page.locator('.move-list .move.current');
		const ply = await current.getAttribute('data-ply');
		await swipeShort(page);
		await expect(current).toHaveAttribute('data-ply', ply!);
	});

	test('the moves explored over a puzzle', async ({ page }) => {
		await openSolver(page);
		const puzzle = await dealt(page);
		await page.getByRole('button', { name: 'Solution' }).click();
		await page.getByRole('link', { name: 'Analyse' }).click();
		await expect(page).toHaveURL(/\/puzzles\/analysis\?/);
		await settled(page);
		// A line of the player's own, off the puzzle's: a wrong first move.
		const previous = page.getByRole('button', { name: 'Previous move', exact: true });
		while (await previous.isEnabled()) await previous.click();
		await page.getByRole('button', { name: 'Next move', exact: true }).click();
		const tree = page.locator('.tree');
		const before = await tree.locator('button.move').count();
		await drag(page, wrongMove(puzzle.fen, puzzle.moves));
		await expect(tree.locator('button.move')).toHaveCount(before + 1);
		await expect(tree.locator('.variation')).not.toHaveCount(0);
		const line = await tree.textContent();
		const current = await tree.locator('.move.current').getAttribute('data-node');
		await swipeShort(page);
		await expect(tree).toHaveText(line!);
		await expect(tree.locator('.move.current')).toHaveAttribute('data-node', current!);
	});

	test('a game against a bot that is thinking', async ({ page }) => {
		await startBotGame(page, 'Kasia', { colour: 'White', time: 'None' });
		await play(page, 'e2e4');
		expect(await moves(page).count()).toBe(1);
		await swipeShort(page);
		// The same game, its engine still on its reply.
		await expect.poll(() => moves(page).count(), { timeout: 15_000 }).toBe(2);
	});

	test('a half-typed name', async ({ page }) => {
		await open(page, 'profile');
		await settled(page);
		const field = page.getByLabel('Your name');
		await field.fill('Ana Lu');
		await swipeShort(page);
		await expect(field).toHaveValue('Ana Lu');
	});

	test("an online game's connection", async ({ browser }) => {
		const [ana, bo] = await seatFriends(browser, { viewport: { width: 402, height: 812 } });
		await asHomeScreenApp(ana);
		await swipeShort(ana);
		// The game still runs between the two: a move either side makes reaches the other.
		const white = (await ana.locator('.cg-wrap.orientation-white').count()) ? ana : bo;
		await play(white, 'e2e4');
		for (const page of [ana, bo]) await expect(moves(page)).toHaveCount(1);
		await ana.context().close();
		await bo.context().close();
	});
});
