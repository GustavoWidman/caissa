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
