import { expect, test } from '@playwright/test';
import { open, storedSetting } from './app.ts';

test('a board theme picked in settings survives a reload', async ({ page }) => {
	await open(page, 'appearance');
	const brown = page.getByRole('radio', { name: 'Brown' });
	await brown.click();
	await expect(brown).toHaveAttribute('aria-checked', 'true');
	await expect.poll(() => storedSetting(page, 'board')).toBe('brown');
	await page.reload();
	await expect(page.getByRole('radio', { name: 'Brown' })).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByRole('radio', { name: 'Green' })).toHaveAttribute('aria-checked', 'false');
});

test.describe('a piece set picked in settings', () => {
	test.use({ serviceWorkers: 'block' });

	test('reaches the board only once its images have loaded', async ({ page }) => {
		await open(page, 'appearance');
		const board = page.locator('.board-frame');
		// The board's pieces, as the images its style names, once the set in use has loaded.
		const piecesOf = () =>
			board.evaluate((el) => getComputedStyle(el).getPropertyValue('--piece-white-king'));
		await expect.poll(piecesOf).toMatch(/^url\("blob:/);
		const staunty = await piecesOf();
		let arrive!: () => void;
		const arrived = new Promise<void>((done) => (arrive = done));
		await page.route('**/pieces/tatiana/**', async (route) => {
			await arrived;
			await route.continue();
		});

		const tatiana = page.getByRole('radio', { name: 'Tatiana' });
		await tatiana.click();
		await expect(tatiana).toHaveAttribute('aria-checked', 'true');
		await page.waitForTimeout(300);
		expect(await piecesOf()).toBe(staunty);

		arrive();
		await expect.poll(piecesOf).not.toBe(staunty);
		await expect.poll(piecesOf).toMatch(/^url\("blob:/);
		await expect(tatiana).toHaveAttribute('aria-checked', 'true');
	});
});
