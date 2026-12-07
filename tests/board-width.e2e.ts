import { expect, test, type Page } from '@playwright/test';
import { drag, importGame, open, openReview, startBotGame } from './app.ts';

/** On a phone the board spans the screen from edge to edge, the most room there is to move. */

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
				await startBotGame(page, 'Pip', { preset });
				await expectFullWidth(page);
				await expectControlsOnScreen(page, safeBottom);
			});

		test('lets the bot and Caissa speak over the board, in bubbles of one size, without moving it', async ({
			page
		}) => {
			await startBotGame(page, 'Pip', { preset: 'Friendly' });
			const board = page.locator('cg-board');
			await expect(board).toBeVisible();
			const before = (await board.boundingBox())!;
			const speech = page.locator('[data-region="speech"]');
			const area = (await speech.boundingBox())!;
			expect(area.y + area.height).toBeLessThanOrEqual(before.y);
			// The bot greets as the game opens, in a bubble over the board.
			const bubbles = speech.locator('.bubble');
			await expect(bubbles).toHaveCount(1);
			const greeting = (await bubbles.first().boundingBox())!;
			// A hint asked for while it speaks comes in under the bot's line, or in its place on a
			// phone with room for one bubble, in a bubble of the same size.
			await page.getByRole('button', { name: 'Hint' }).click();
			await expect(
				speech.getByText(/./).filter({ hasNotText: 'Hi! Which one' }).first()
			).toBeVisible();
			await page.waitForTimeout(500);
			expect(await board.boundingBox()).toEqual(before);
			expect(await speech.boundingBox()).toEqual(area);
			const shown = await bubbles.evaluateAll((els) =>
				els.map((el) => {
					const box = el.getBoundingClientRect();
					return { y: box.y, width: box.width, height: box.height };
				})
			);
			for (const box of shown) {
				expect(box.width).toBeCloseTo(greeting.width, 0);
				expect(box.height).toBeCloseTo(greeting.height, 0);
				expect(box.y).toBeGreaterThanOrEqual(area.y - 0.5);
				expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height + 0.5);
			}
			await expectFullWidth(page);
		});

		test('keeps the moves under the board, empty until the first', async ({ page }) => {
			await startBotGame(page, 'Pip', { preset: 'Challenge' });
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
			await importGame(page, 'tests/fixtures/brilliant-review.json');
			await openReview(page, 'e2e-brilliant-review');
			await expect(page.getByRole('status')).toHaveCount(0, { timeout: 120_000 });
			await page.getByRole('button', { name: 'Start review' }).click();
			await expectFullWidth(page);
		});

		test('fills the width in analysis', async ({ page }) => {
			await open(page, 'analysis');
			await expectFullWidth(page);
		});
	});
}
