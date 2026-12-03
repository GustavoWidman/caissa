import { expect, test } from '@playwright/test';

test('says which version runs, in Settings', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByText(/^caissa \d+\.\d+\.\d+$/)).toBeVisible();
});
