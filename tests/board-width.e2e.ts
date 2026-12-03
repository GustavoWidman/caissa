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

		test('lets Caissa and the bot speak above the board without moving it', async ({ page }) => {
			await start(page, 'Friendly');
			const board = page.locator('cg-board');
			await expect(board).toBeVisible();
			const before = (await board.boundingBox())!;
			// The bot greets as the game opens; ask for a hint while it still speaks.
			const line = page.locator('.talk .speech .bubble');
			await expect(line).toBeVisible();
			await page.getByRole('button', { name: 'Hint' }).click();
			const note = page.locator('.talk .coach .bubble');
			await expect(note).toBeVisible();
			expect(await board.boundingBox()).toEqual(before);
			const navbar = (await page.locator('.navbar').boundingBox())!;
			const said = (await line.boundingBox())!;
			const told = (await note.boundingBox())!;
			// Caissa's note stands on the bot's line, which stands on the bot's bar, all in view.
			expect(told.y).toBeGreaterThanOrEqual(navbar.y + navbar.height);
			expect(told.y + told.height).toBeLessThanOrEqual(said.y);
			expect(said.y + said.height).toBeLessThanOrEqual(before.y);
			await expectFullWidth(page);
		});

		test('fills the width in a review', async ({ page }) => {
			await page.goto('/settings');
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
