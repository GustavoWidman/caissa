import { expect, test, type Page } from '@playwright/test';

/** On a phone the board spans the screen from edge to edge, the most room there is to move. */

async function start(page: Page, preset: 'Friendly' | 'Challenge') {
	await page.goto('/play');
	await page.getByRole('radio', { name: /^Pip\b/ }).click();
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: preset }).click();
	await page.getByRole('button', { name: 'Play Pip' }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
}

/**
 * Chessground rounds the board down to a multiple of 8 device pixels, so it may fall short of
 * the screen by up to 8 of them, split between both sides.
 */
async function expectFullWidth(page: Page) {
	const board = page.locator('cg-board');
	await expect(board).toBeVisible();
	const width = page.viewportSize()!.width;
	const slack = 8 / (await page.evaluate(() => devicePixelRatio));
	await expect
		.poll(async () => {
			const box = (await board.boundingBox())!;
			const right = width - box.x - box.width;
			return (
				box.x >= -0.01 && right >= -0.01 && box.x + right < slack && Math.abs(box.x - right) < 1
			);
		})
		.toBe(true);
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(overflow).toBe(0);
}

async function point(page: Page, square: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const size = box.width / 8;
	return {
		x: box.x + (square.charCodeAt(0) - 96.5) * size,
		y: box.y + (8.5 - Number(square[1])) * size
	};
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

/** The game's controls stay on screen, above the home indicator. */
async function expectControlsOnScreen(page: Page, safeBottom: number) {
	const toolbar = page.getByRole('navigation', { name: 'Game controls' });
	const box = (await toolbar.boundingBox())!;
	expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height - safeBottom + 0.5);
}

for (const standalone of [false, true]) {
	test.describe(`the board on a phone${standalone ? ', installed' : ''}`, () => {
		test.skip(({ isMobile }) => !isMobile, 'the edge-to-edge board is for phones');
		const safeBottom = standalone ? 34 : 0;
		// An installed app on an iPhone 16 Pro, under its opaque status bar.
		if (standalone) test.use({ viewport: { width: 402, height: 812 } });

		test.beforeEach(async ({ context }) => {
			if (!standalone) return;
			await context.addInitScript(() => {
				document.addEventListener('DOMContentLoaded', () => {
					const style = document.createElement('style');
					style.textContent =
						':root { --safe-top: 0px !important; --safe-bottom: 34px !important; }';
					document.head.append(style);
				});
			});
			await context.route('**/*.css', async (route) => {
				const response = await route.fetch();
				const body = (await response.text()).replace(/\(display-mode: *standalone\)/g, 'all');
				await route.fulfill({ response, body });
			});
		});

		for (const preset of ['Friendly', 'Challenge'] as const)
			test(`fills the width in a ${preset.toLowerCase()} game`, async ({ page }) => {
				await start(page, preset);
				await expectFullWidth(page);
				await expectControlsOnScreen(page, safeBottom);
			});

		test('lets Caissa and the bot speak under the board, one at a time, without moving it', async ({
			page
		}) => {
			await start(page, 'Friendly');
			const board = page.locator('cg-board');
			await expect(board).toBeVisible();
			const before = (await board.boundingBox())!;
			const message = page.locator('[data-region="message"]');
			const area = (await message.boundingBox())!;
			// The bot greets as the game opens; ask for a hint while it still speaks.
			const line = message.locator('.speech .bubble');
			await expect(line).toBeVisible();
			const said = (await line.boundingBox())!;
			expect(said.y).toBeGreaterThanOrEqual(area.y);
			expect(said.y + said.height).toBeLessThanOrEqual(area.y + area.height + 0.5);
			await page.getByRole('button', { name: 'Hint' }).click();
			const note = message.locator('.coach .bubble');
			await expect(note).toBeVisible();
			expect(await board.boundingBox()).toEqual(before);
			expect(await message.boundingBox()).toEqual(area);
			const told = (await note.boundingBox())!;
			// Caissa's note, in full, in the area under the board, in place of the bot's line.
			expect(area.y).toBeGreaterThanOrEqual(before.y + before.height);
			expect(told.y).toBeGreaterThanOrEqual(area.y);
			expect(told.y + told.height).toBeLessThanOrEqual(area.y + area.height + 0.5);
			await expect(line).toBeHidden();
			await expectFullWidth(page);
		});

		test('keeps the moves under the board, empty until the first', async ({ page }) => {
			await start(page, 'Challenge');
			const strip = page.locator('[data-region="strip"]');
			const board = page.locator('cg-board');
			await expect(board).toBeVisible();
			await expect(strip.getByRole('button')).toHaveCount(0);
			const before = { strip: (await strip.boundingBox())!, board: (await board.boundingBox())! };
			expect(before.strip.y).toBeGreaterThan(before.board.y + before.board.height);

			await drag(page, 'e2e4');
			await expect(strip.locator('button.move')).toHaveCount(2, { timeout: 20_000 });
			const previous = strip.getByRole('button', { name: 'Previous move' });
			const next = strip.getByRole('button', { name: 'Next move' });
			await expect(next).toBeDisabled();
			await previous.click();
			await expect(strip.locator('button.move.current')).toContainText('e4');
			await next.click();
			await expect(next).toBeDisabled();
			expect(await strip.boundingBox()).toEqual(before.strip);
			expect(await board.boundingBox()).toEqual(before.board);
			// The opening shows under the title.
			await expect(page.locator('.navbar .opening')).toContainText(/\w/);
		});

		test('fills the width in a review', async ({ page }) => {
			await page.goto('/more/data');
			await page.locator('input[type=file]').setInputFiles('tests/fixtures/brilliant-review.json');
			await expect(page.getByText('Imported 1 game.')).toBeVisible();
			await page.goto('/review/e2e-brilliant-review');
			await expect(page.getByRole('status')).toHaveCount(0, { timeout: 120_000 });
			await page.getByRole('button', { name: 'Start review' }).click();
			await expectFullWidth(page);
		});

		test('fills the width in analysis', async ({ page }) => {
			await page.goto('/analysis');
			await expectFullWidth(page);
		});
	});
}
