import { expect, test, type Page } from '@playwright/test';
import { MOVE_CLASSES } from '#lib/ui/classes.ts';

/** In both fixtures White's Qg8+ sacrifices the queen into smothered mate: a brilliant move. */
const REVIEW = 'tests/fixtures/brilliant-review.json';
const LIVE = 'tests/fixtures/brilliant-live.json';

async function importGames(page: Page, file: string) {
	await page.goto('/more/data');
	await page.locator('input[type=file]').setInputFiles(file);
	await expect(page.getByText('Imported 1 game.')).toBeVisible();
}

/** A field of the settings record IndexedDB holds, once its write has committed. */
function stored(page: Page, key: string): Promise<unknown> {
	return page.evaluate(
		(key) =>
			new Promise<unknown>((done) => {
				const open = indexedDB.open('caissa');
				open.onsuccess = () => {
					const get = open.result.transaction('settings').objectStore('settings').get('settings');
					get.onsuccess = () => {
						done(get.result?.[key]);
						open.result.close();
					};
					get.onerror = () => done(undefined);
				};
				open.onerror = () => done(undefined);
			}),
		key
	);
}

interface Moment {
	readonly at: number;
	/**
	 * `show`: a flourish first shows on screen. `land`: it hands over to the board's badge, or
	 * is cut short. `moves`: the move list changes.
	 */
	readonly kind: 'show' | 'land' | 'moves';
	/** Moves in the move list at that moment. */
	readonly moves: number;
	/** Whether the board's own badge on the last move shows. */
	readonly badge: boolean;
	/** Whether pieces are still moving: sliding into place, or replaying a jump. */
	readonly moving: boolean;
}

/**
 * Records, frame by frame from now on, when a flourish shows and lands and when the move
 * list changes. Counts the frames where a flourish shows while pieces move, those where the
 * board replays a jump, and those where the board's own brilliant badge shows before any
 * flourish has. A flourish has landed once it turns inert on its way out or leaves the page.
 */
async function watch(page: Page) {
	await page.evaluate((brilliant) => {
		const log: Moment[] = [];
		const seen = { log, overlap: 0, replaying: 0, early: 0 };
		(window as unknown as { seen: typeof seen }).seen = seen;
		const showing = () =>
			[...document.querySelectorAll('.flourish:not([inert]) > *')].some(
				(el) => Number(getComputedStyle(el).opacity) > 0
			);
		const live = () => document.querySelector('.flourish:not([inert])') !== null;
		const moves = () => document.querySelectorAll('.move-list button.move').length;
		const replaying = () => document.querySelector('.board-frame.replaying') !== null;
		const moving = () => replaying() || document.querySelector('cg-board piece.anim') !== null;
		const brilliantBadge = () =>
			[...document.querySelectorAll('.move-badge')].some(
				(badge) =>
					badge.querySelector(`circle[fill="${brilliant}"]`) !== null &&
					getComputedStyle(badge).visibility === 'visible'
			);
		const note = (kind: Moment['kind']) => {
			const badge = document.querySelector('.move-badge');
			log.push({
				at: performance.now(),
				kind,
				moves: moves(),
				badge: badge !== null && getComputedStyle(badge).visibility === 'visible',
				moving: moving()
			});
		};
		let shown = showing();
		let showed = false;
		let playing = live();
		let count = moves();
		const frame = () => {
			const now = showing();
			if (now && moving()) seen.overlap++;
			if (replaying()) seen.replaying++;
			if (now && !shown) note('show');
			shown = now;
			showed ||= now;
			if (!showed && brilliantBadge()) seen.early++;
			if (playing && !live()) note('land');
			playing = live();
			if (moves() !== count) {
				count = moves();
				note('moves');
			}
			requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
	}, MOVE_CLASSES.brilliant.color);
}

const seen = (page: Page) =>
	page.evaluate(
		() =>
			(
				window as unknown as {
					seen: { log: Moment[]; overlap: number; replaying: number; early: number };
				}
			).seen
	);

/** Opens the review once its analysis is in, on the position before White's sacrifice. */
async function beforeSacrifice(page: Page) {
	await page.goto('/review/e2e-brilliant-review');
	await expect(page.getByRole('status')).toHaveCount(0, { timeout: 120_000 });
	await page.getByRole('button', { name: 'Start review' }).click();
	await page.getByRole('button', { name: 'Next move' }).click();
	await expect(page.locator('.move-badge')).toBeVisible();
	await expect(page.locator('.flourish')).toHaveCount(0);
}

test.describe('the brilliant flourish in a review', () => {
	test.setTimeout(180_000);
	test.beforeEach(({ page }) => importGames(page, REVIEW));

	test('plays once on the brilliant move and settles into the badge', async ({ page }) => {
		await beforeSacrifice(page);
		await watch(page);
		await page.getByRole('button', { name: 'Next move' }).click();
		await expect(page.locator('.flourish')).toHaveCount(1);
		await expect(page.locator('.flourish')).toHaveCount(0);
		await expect(page.locator('.move-badge')).toBeVisible();
		const { log, overlap, early } = await seen(page);
		expect(log.filter((m) => m.kind === 'show')).toHaveLength(1);
		expect(overlap).toBe(0);
		expect(early).toBe(0);
		expect(log.find((m) => m.kind === 'land')?.badge).toBe(true);
	});

	/** Goes back to the start, then jumps three moves at once onto White's sacrifice. */
	async function jumpOntoSacrifice(page: Page) {
		await beforeSacrifice(page);
		await page.getByRole('button', { name: 'Start', exact: true }).click();
		await expect(page.locator('.board-frame')).not.toHaveClass(/replaying/);
		await expect(page.locator('.move-badge')).toHaveCount(0);
		await watch(page);
		await jumpTo(page, 3);
	}

	/** Jumps to a position by the move list, or on a phone, which has none, by the graph. */
	async function jumpTo(page: Page, ply: number) {
		const move = page.locator(`.move-list button.move[data-ply="${ply}"]`);
		if (await move.isVisible()) return move.click();
		const graph = page.getByRole('slider', { name: 'Evaluation graph' });
		const last = Number(await graph.getAttribute('aria-valuemax'));
		const box = (await graph.boundingBox())!;
		await graph.click({ position: { x: (box.width * ply) / last, y: box.height / 2 } });
	}

	test('waits for a jump onto the brilliant move to settle, then plays once', async ({ page }) => {
		await jumpOntoSacrifice(page);
		await expect(page.locator('.flourish')).toHaveCount(1);
		await expect(page.locator('.flourish')).toHaveCount(0);
		const { log, overlap, replaying, early } = await seen(page);
		expect(replaying).toBeGreaterThan(0);
		expect(overlap).toBe(0);
		expect(early).toBe(0);
		expect(log.filter((m) => m.kind === 'show')).toHaveLength(1);
		expect(log.find((m) => m.kind === 'land')?.badge).toBe(true);
	});

	test('plays in full when a press on the board cuts the replay short', async ({
		page,
		isMobile
	}) => {
		await jumpOntoSacrifice(page);
		await expect(page.locator('.board-frame')).toHaveClass(/replaying/);
		const box = (await page.locator('cg-board').boundingBox())!;
		const [x, y] = [box.x + box.width * 0.06, box.y + box.height * 0.56];
		if (isMobile) await page.touchscreen.tap(x, y);
		else await page.mouse.click(x, y);
		await expect(page.locator('.board-frame')).not.toHaveClass(/replaying/);
		await expect(page.locator('.flourish')).toHaveCount(1);
		await expect(page.locator('.flourish')).toHaveCount(0);
		const { log, overlap, early } = await seen(page);
		expect(overlap).toBe(0);
		expect(early).toBe(0);
		expect(log.filter((m) => m.kind === 'show')).toHaveLength(1);
		expect(log.find((m) => m.kind === 'land')?.badge).toBe(true);
	});

	for (const [name, key, value, change] of [
		[
			'with its setting off',
			'celebrateBrilliant',
			false,
			(page: Page) => page.getByText('Celebrate brilliant moves').click()
		],
		[
			'with animation off',
			'animation',
			'off',
			(page: Page) =>
				page
					.getByRole('radiogroup', { name: 'Animation' })
					.getByRole('radio', { name: 'Off' })
					.click()
		]
	] as const)
		test(`stays off ${name}`, async ({ page }) => {
			await page.goto('/more/gameplay');
			await change(page);
			await expect.poll(() => stored(page, key)).toBe(value);
			await beforeSacrifice(page);
			await watch(page);
			await page.getByRole('button', { name: 'Next move' }).click();
			await expect(page.locator('.move-badge')).toBeVisible();
			await page.waitForTimeout(1_500);
			expect((await seen(page)).log).toEqual([]);
		});
});

test('a live game holds the bot’s reply until the flourish settles', async ({ page, isMobile }) => {
	test.setTimeout(60_000);
	await importGames(page, LIVE);
	await page.goto('/play/e2e-brilliant-live');
	await expect(page.locator('cg-board')).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	await watch(page);
	const box = (await page.locator('cg-board').boundingBox())!;
	const at = (square: string) => ({
		x: box.x + (square.charCodeAt(0) - 97 + 0.5) * (box.width / 8),
		y: box.y + (8 - Number(square[1]) + 0.5) * (box.width / 8)
	});
	for (const square of ['d5', 'g8']) {
		const { x, y } = at(square);
		if (isMobile) await page.touchscreen.tap(x, y);
		else await page.mouse.click(x, y);
	}
	await expect(page.locator('.move-list button.move')).toHaveCount(2, { timeout: 20_000 });
	const { log, overlap, early } = await seen(page);
	const trace = JSON.stringify(log);
	const start = log.find((m) => m.kind === 'show');
	const land = log.find((m) => m.kind === 'land');
	const reply = log.find((m) => m.kind === 'moves' && m.moves === 2);
	expect(start?.moves, trace).toBe(1);
	expect(overlap, trace).toBe(0);
	expect(early, trace).toBe(0);
	expect(land?.moves, trace).toBe(1);
	expect(land?.badge, trace).toBe(true);
	expect(reply!.at, trace).toBeGreaterThanOrEqual(land!.at);
});
