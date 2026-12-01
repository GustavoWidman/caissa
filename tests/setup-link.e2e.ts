import { expect, test } from '@playwright/test';

test('a link can preselect the opponent on the setup screen', async ({ page }) => {
	await page.goto('/play?opponent=friend');
	await expect(page.getByRole('radio', { name: /A friend on this device/ })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await page.goto('/play?opponent=felix');
	await expect(page.getByRole('radio', { name: /Felix/ })).toHaveAttribute('aria-checked', 'true');
});
