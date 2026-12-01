import { expect, test, type Page } from '@playwright/test';

const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3'];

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

test('the result card sums up the game and hands its analysis to the review', async ({ page }) => {
	test.setTimeout(120_000);
	await settle(page);
	await startAgainst(page, 'Pip');
	let next = 0;
	for (let i = 0; i < 2; i++) {
		next = await playOne(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moveCount(page));
	}

	const narrow = (page.viewportSize()?.width ?? 0) < 760;
	if (narrow) await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Resign' }).click();
	const ended = Date.now();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();

	const card = page.getByRole('dialog', { name: 'Pip won' });
	await expect(card).toContainText('by resignation');
	await expect(card.getByLabel(/^Rating change [+−±]\d+$/)).toBeVisible();
	await expect(card.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(card.getByLabel('Pip accuracy')).toHaveText(/^\d+\.\d$/);
	test.info().annotations.push({ type: 'accuracy shown', description: `${Date.now() - ended} ms` });
	for (const label of ['Brilliant', 'Great move', 'Best move', 'Mistake', 'Miss', 'Blunder'])
		await expect(card.getByRole('rowheader', { name: label })).toBeVisible();
	await expect(card.getByRole('rowheader', { name: 'Game rating' })).toBeVisible();
	await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });

	const workers: string[] = [];
	page.on('worker', (worker) => workers.push(worker.url()));
	await card.getByRole('link', { name: 'Game review' }).click();
	await expect(page).toHaveURL(/\/review\/[^/]+$/);
	await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(page.getByRole('button', { name: 'Start review' })).toBeEnabled();
	await expect(page.getByRole('status')).toHaveCount(0);
	expect(workers).toEqual([]);
});

test('a premove plays as soon as the bot moves', async ({ page }) => {
	await settle(page);
	await startAgainst(page, 'Pip');
	await drag(page, 'e2e4');
	await drag(page, 'd2d4');
	await expect(page.locator('square.current-premove')).toHaveCount(2);
	await expect(page.locator('.move-list button.move').nth(2)).toHaveText(/d4/, {
		timeout: 15_000
	});
});

test('the undefended overlay turns on from the aids sheet', async ({ page }) => {
	await settle(page);
	await startAgainst(page, 'Pip');
	await expect(page.locator('.aid-undefended')).toHaveCount(0);
	await page.getByRole('button', { name: 'Aids' }).click();
	const sheet = page.getByRole('dialog', { name: 'Aids' });
	await sheet.getByText('Undefended pieces').click();
	await expect(sheet.getByRole('switch', { name: 'Undefended pieces' })).toBeChecked();
	await page.keyboard.press('Escape');
	await expect(page.locator('.aid-undefended').first()).toBeAttached();
});
