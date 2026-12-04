import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * On a phone, the coach's note shows whole in the message area under the board: its bubble and
 * the coach's face inside the area, and nothing to scroll there. Measured with an iPhone's safe
 * areas, its status bar over the screen and its home indicator under it.
 */

const PHONES = [
	// An iPhone 13 or 14 in Safari.
	{ viewport: { width: 390, height: 844 }, top: 47, bottom: 34 },
	// An iPhone SE.
	{ viewport: { width: 375, height: 667 }, top: 20, bottom: 0 }
];

/** Whether the coach's bubble and face lie whole in the message area, which has nothing to scroll. */
function noteFits(page: Page) {
	return page.evaluate(() => {
		const area = document.querySelector('[data-region="message"]') as HTMLElement;
		const outer = area.getBoundingClientRect();
		const parts = ['.coach .bubble', '.coach .face'].map((s) =>
			document.querySelector(s)!.getBoundingClientRect()
		);
		const within = parts.every(
			(box) => box.top >= outer.top - 0.5 && box.bottom <= outer.bottom + 0.5
		);
		return { within, scrolls: area.scrollHeight > area.clientHeight + 1 };
	});
}

for (const phone of PHONES)
	test.describe(`on a ${phone.viewport.width}×${phone.viewport.height} phone`, () => {
		test.skip(({ isMobile }) => !isMobile, 'a phone');
		test.use({ viewport: phone.viewport, serviceWorkers: 'block' });

		test.beforeEach(async ({ context }) => {
			await context.addInitScript(
				({ top, bottom }) => {
					document.addEventListener('DOMContentLoaded', () => {
						const style = document.createElement('style');
						style.textContent = `:root { --safe-top: ${top}px !important; --safe-bottom: ${bottom}px !important; }`;
						document.head.append(style);
					});
				},
				{ top: phone.top, bottom: phone.bottom }
			);
		});

		test('every note of a review shows whole under the board', async ({ page }) => {
			test.setTimeout(120_000);
			await page.goto('/more/data');
			await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
			await expect(page.getByText('Imported 1 game.')).toBeVisible();
			const analysis = JSON.parse(readFileSync('tests/fixtures/review-game-analysis.json', 'utf8'));
			await page.evaluate(
				(analysis) =>
					new Promise<void>((resolve, reject) => {
						const open = indexedDB.open('caissa');
						open.onsuccess = () => {
							const tx = open.result.transaction('analyses', 'readwrite');
							tx.objectStore('analyses').put(analysis);
							tx.oncomplete = () => resolve();
							tx.onerror = () => reject(tx.error);
						};
					}),
				analysis
			);
			await page.goto('/review/e2e-review-game');
			await page.getByRole('button', { name: 'Start review' }).click();
			const next = page.getByRole('button', { name: 'Next move' });
			const coach = page.locator('.coach');
			await expect(coach).toBeVisible();
			const problems: string[] = [];
			for (let ply = 1; ; ply++) {
				await page.waitForTimeout(350);
				const fit = await noteFits(page);
				if (!fit.within || fit.scrolls)
					problems.push(`ply ${ply}: ${JSON.stringify(fit)} ${await coach.innerText()}`);
				if (await next.isDisabled()) break;
				await next.click();
			}
			expect(problems).toEqual([]);
		});

		test('the coach’s notes in a game show whole under the board', async ({ page }) => {
			await page.goto('/play?opponent=pip&step=options');
			await page.getByRole('radio', { name: 'Friendly' }).click();
			await page.getByRole('button', { name: 'Play Pip' }).click();
			await expect(page).toHaveURL(/\/play\/[^/]+$/);
			await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
			// A move ends the bot's greeting; after its reply, Caissa speaks when asked for a hint.
			const board = (await page.locator('cg-board').boundingBox())!;
			const cell = board.width / 8;
			for (const [file, rank] of [
				[4, 2],
				[4, 4]
			] as const)
				await page.mouse.click(board.x + (file + 0.5) * cell, board.y + (8.5 - rank) * cell);
			await expect(page.locator('.move-list button.move')).toHaveCount(2, { timeout: 15_000 });
			await page.getByRole('button', { name: 'Hint' }).click();
			const coach = page.locator('.coach');
			await expect(coach).toBeVisible();
			await page.waitForTimeout(400);
			const fit = await noteFits(page);
			expect(fit.within).toBe(true);
			expect(fit.scrolls).toBe(false);
			// The longest kind of note: a headline and a three-line explanation.
			await coach.evaluate((el) => {
				el.querySelector('.headline span')!.textContent = 'Best move.';
				let body = el.querySelector('.body');
				if (!body) {
					body = document.createElement('p');
					body.className = el.querySelector('.headline')!.className.replace('headline', 'body');
					el.querySelector('.headline')!.after(body);
				}
				body.textContent =
					'Ba7 traps the black rook on b8. It has no safe square. After 37.Ba7 Rxb7 38.Rxb7, you have won a rook for a pawn.';
			});
			const long = await noteFits(page);
			expect(long.within).toBe(true);
			expect(long.scrolls).toBe(false);
		});

		test('the bot’s line gives way to the coach’s note, so one note shows at a time', async ({
			page
		}) => {
			await page.goto('/play?opponent=pip&step=options');
			await page.getByRole('radio', { name: 'Friendly' }).click();
			await page.getByRole('button', { name: 'Play Pip' }).click();
			await expect(page).toHaveURL(/\/play\/[^/]+$/);
			// The bot greets as the game opens; a hint asked for then takes the area.
			const line = page.locator('[data-region="message"] .speech .bubble');
			await expect(line).toBeVisible();
			await page.getByRole('button', { name: 'Hint' }).click();
			await expect(page.locator('.coach')).toBeVisible();
			await expect(line).toBeHidden();
			await page.waitForTimeout(400);
			expect(await noteFits(page)).toEqual({ within: true, scrolls: false });
		});
	});
