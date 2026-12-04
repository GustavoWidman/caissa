import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

test('the offline link on the puzzles hub opens the Data screen, where Download is', async ({
	page
}) => {
	await page.goto('/puzzles');
	await page.getByRole('link', { name: 'Save every puzzle for offline play' }).click();
	await expect(page).toHaveURL(/\/more\/data$/);
	await expect(page.getByRole('button', { name: /^Download/ })).toBeVisible();
});

test('the two link screens name each other by the titles they carry', async ({ page }) => {
	await page.goto('/account/link');
	await expect(page.getByText('open More › Account › Link another device.')).toBeVisible();
	await page.goto('/account/code');
	await expect(page).toHaveTitle(/^Link another device/);
	await page.getByRole('main').getByRole('link', { name: 'Account', exact: true }).click();
	await expect(page).toHaveURL(/\/account$/);
});
