import { expect, test, type Page } from '@playwright/test';

/** The board theme in the settings record IndexedDB holds, once its write has committed. */
function storedBoard(page: Page): Promise<string | undefined> {
	return page.evaluate(
		() =>
			new Promise<string | undefined>((done) => {
				const open = indexedDB.open('caissa');
				open.onsuccess = () => {
					const get = open.result.transaction('settings').objectStore('settings').get('settings');
					get.onsuccess = () => {
						done(get.result?.board);
						open.result.close();
					};
					get.onerror = () => done(undefined);
				};
				open.onerror = () => done(undefined);
			})
	);
}

test('a board theme picked in settings survives a reload', async ({ page }) => {
	await page.goto('/more/appearance');
	const brown = page.getByRole('radio', { name: 'Brown' });
	await brown.click();
	await expect(brown).toHaveAttribute('aria-checked', 'true');
	await expect.poll(() => storedBoard(page)).toBe('brown');
	await page.reload();
	await expect(page.getByRole('radio', { name: 'Brown' })).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByRole('radio', { name: 'Green' })).toHaveAttribute('aria-checked', 'false');
});

test.describe('a piece set picked in settings', () => {
	test.use({ serviceWorkers: 'block' });

	test('reaches the board only once its images have loaded', async ({ page }) => {
		await page.goto('/more/appearance');
		const board = page.locator('.board-frame');
		await expect(board).toHaveAttribute('style', /\/pieces\/staunty\//);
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
		await expect(board).toHaveAttribute('style', /\/pieces\/staunty\//);

		arrive();
		await expect(board).toHaveAttribute('style', /\/pieces\/tatiana\//);
		await expect(tatiana).toHaveAttribute('aria-checked', 'true');
	});
});
