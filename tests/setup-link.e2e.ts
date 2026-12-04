import { expect, test } from '@playwright/test';

test('a link can preselect the opponent on the setup screen', async ({ page }) => {
	await page.goto('/play?opponent=friend');
	await expect(
		page
			.getByRole('button', { name: /^A friend on this device/ })
			.getByRole('img', { name: 'Picked' })
	).toBeVisible();
	await page.goto('/play?opponent=felix');
	await expect(page.getByRole('radio', { name: /Felix/ })).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByRole('img', { name: 'Picked' })).toHaveCount(0);
});
