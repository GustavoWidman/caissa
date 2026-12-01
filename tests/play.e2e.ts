import { expect, test, type Page } from '@playwright/test';

/** Moves that stay legal in almost any opening, so a bot's reply rarely blocks the plan. */
const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3'];

/** Waits out the service worker's first install, which reloads the page once. */
async function settle(page: Page) {
	await page.goto('/');
	await expect
		.poll(
			() => page.evaluate(() => navigator.serviceWorker.controller !== null).catch(() => false),
			{
				timeout: 30_000
			}
		)
		.toBe(true);
}

async function startAgainst(page: Page, bot: string) {
	await page.goto('/play');
	await page.getByRole('radio', { name: new RegExp(`^${bot}\\b`) }).click();
	await page.getByRole('radio', { name: 'Challenge' }).click();
	await page.getByRole('button', { name: `Play ${bot}` }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('cg-board')).toBeVisible();
}

const moveCount = (page: Page) => page.locator('.move-list button.move').count();

async function point(page: Page, square: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const size = box.width / 8;
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	return { x: box.x + (file + 0.5) * size, y: box.y + (7 - rank + 0.5) * size };
}

/** Drags a piece in small steps, as a hand would. */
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

/** Plays the first legal move of `plan` from `from` on, and returns the index after it. */
async function playOne(page: Page, plan: readonly string[], from: number): Promise<number> {
	const before = await moveCount(page);
	for (let i = from; i < plan.length; i++) {
		await drag(page, plan[i]!);
		const moved = await expect
			.poll(() => moveCount(page), { timeout: 1_000 })
			.toBeGreaterThan(before)
			.then(() => true)
			.catch(() => false);
		if (moved) return i + 1;
	}
	throw new Error('no move in the plan was legal');
}

async function botReplies(page: Page, after: number) {
	await expect.poll(() => moveCount(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(after + 1);
}

test('a game against Pip: moves, reload, resign, then it is in the list', async ({ page }) => {
	await settle(page);
	await startAgainst(page, 'Pip');
	let next = 0;
	for (let i = 0; i < 2; i++) {
		next = await playOne(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moveCount(page));
	}
	expect(await moveCount(page)).toBe(4);

	await page.reload();
	await expect(page.locator('.move-list button.move')).toHaveCount(4);
	next = await playOne(page, KNIGHT_SHUFFLE, next);
	await botReplies(page, 5);

	const narrow = (page.viewportSize()?.width ?? 0) < 760;
	if (narrow) await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Resign' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
	await expect(page.getByRole('heading', { name: 'Pip won' })).toBeVisible();

	await page.goto('/games');
	await expect(page.getByText('Pip').filter({ visible: true }).first()).toBeVisible();
});

test('a premove plays as soon as the bot moves', async ({ page }) => {
	await settle(page);
	await startAgainst(page, 'Pip');
	await drag(page, 'e2e4');
	await drag(page, 'd2d4');
	await expect(page.locator('square.current-premove')).toHaveCount(2);
	// The bot may answer the premove at once, so the third move is checked, not the count.
	await expect(page.locator('.move-list button.move').nth(2)).toHaveText(/d4/, {
		timeout: 15_000
	});
});

test('the undefended overlay turns on from the aids sheet', async ({ page }) => {
	await settle(page);
	await startAgainst(page, 'Pip');
	await expect(page.locator('square.mark-undefended')).toHaveCount(0);
	await page.getByRole('button', { name: 'Aids' }).click();
	const sheet = page.getByRole('dialog', { name: 'Aids' });
	await sheet.getByText('Undefended pieces').click();
	await expect(sheet.getByRole('switch', { name: 'Undefended pieces' })).toBeChecked();
	await page.keyboard.press('Escape');
	await expect(page.locator('square.mark-undefended').first()).toBeAttached();
});
