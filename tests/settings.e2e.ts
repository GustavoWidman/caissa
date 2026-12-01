import { expect, test } from '@playwright/test';

test('a board theme picked in settings survives a reload', async ({ page }) => {
	await page.goto('/settings');
	const brown = page.getByRole('radio', { name: 'Brown' });
	await brown.click();
	await expect(brown).toHaveAttribute('aria-checked', 'true');
	await page.reload();
	await expect(page.getByRole('radio', { name: 'Brown' })).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByRole('radio', { name: 'Green' })).toHaveAttribute('aria-checked', 'false');
});
