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
	await page.goto('/settings');
	const brown = page.getByRole('radio', { name: 'Brown' });
	await brown.click();
	await expect(brown).toHaveAttribute('aria-checked', 'true');
	await expect.poll(() => storedBoard(page)).toBe('brown');
	await page.reload();
	await expect(page.getByRole('radio', { name: 'Brown' })).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByRole('radio', { name: 'Green' })).toHaveAttribute('aria-checked', 'false');
});
