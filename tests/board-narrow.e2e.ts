import { expect, test, type Page } from '@playwright/test';

/**
 * Between the phone's layout and the sidebar, the board beside its card keeps a sensible size,
 * and grows with the window no faster than the window does.
 */

test.skip(({ isMobile }) => isMobile, 'a wider screen');
test.use({ serviceWorkers: 'block' });

/** The board's width and how far the card beside it overflows sideways, once both hold still. */
async function measure(page: Page) {
	let last = '';
	for (let i = 0; i < 20; i++) {
		const now = JSON.stringify(
			await page.evaluate(() => {
				const side = document.querySelector('[data-region="side"]') as HTMLElement;
				const card = side.getBoundingClientRect();
				const spill = [...side.querySelectorAll('*')].some((el) => {
					const box = el.getBoundingClientRect();
					return box.width > 0 && box.right > card.right + 0.5;
				});
				return {
					board: document.querySelector('cg-board')!.getBoundingClientRect().width,
					spill
				};
			})
		);
		if (now === last) break;
		last = now;
		await page.waitForTimeout(50);
	}
	return JSON.parse(last) as { board: number; spill: boolean };
}

for (const screen of ['the analysis board', 'a game'] as const)
	test(`${screen} keeps a sensible board from 760 to 1000 pixels wide`, async ({ page }) => {
		await page.setViewportSize({ width: 760, height: 900 });
		if (screen === 'a game') {
			await page.goto('/play?opponent=pip&step=options');
			await page.getByRole('radio', { name: 'Friendly' }).click();
			await page.getByRole('button', { name: 'Play Pip' }).click();
			await expect(page).toHaveURL(/\/play\/[^/]+$/);
		} else await page.goto('/analysis');
		await expect(page.locator('cg-board')).toBeVisible();

		const least = { 760: 360, 900: 480, 1000: 560 };
		for (const [width, size] of Object.entries(least)) {
			await page.setViewportSize({ width: Number(width), height: 900 });
			const { board, spill } = await measure(page);
			expect(board, `board at ${width}`).toBeGreaterThanOrEqual(size);
			expect(spill, `the card overflows at ${width}`).toBe(false);
		}

		// Chessground rounds the board down to 8 device pixels, so a step may gain up to 8 more.
		const grain = 8 / (await page.evaluate(() => devicePixelRatio));
		let before: number | null = null;
		for (let width = 760; width <= 1240; width += 20) {
			await page.setViewportSize({ width, height: 900 });
			const { board } = await measure(page);
			if (before !== null) {
				expect(board, `from ${width - 20} to ${width}`).toBeGreaterThanOrEqual(before - grain);
				expect(board - before, `from ${width - 20} to ${width}`).toBeLessThanOrEqual(20 + grain);
			}
			before = board;
		}
	});
