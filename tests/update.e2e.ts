import { expect, test } from '@playwright/test';

test('says which version runs, in About', async ({ page }) => {
	await page.goto('/more/about');
	await expect(page.getByText(/^caissa \d+\.\d+\.\d+$/)).toBeVisible();
});
