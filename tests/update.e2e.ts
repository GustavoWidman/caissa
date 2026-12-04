import { expect, test } from '@playwright/test';
import { open } from './app.ts';

test('says which version runs, in About', async ({ page }) => {
	await open(page, 'about');
	await expect(page.getByText(/^caissa \d+\.\d+\.\d+$/)).toBeVisible();
});
