import { expect, test } from '@playwright/test';
import { installed } from './app.ts';

test('keeps working offline once the service worker is in control', async ({ page, context }) => {
	await installed(page);

	await context.setOffline(true);
	const response = await page.reload();

	expect(response?.fromServiceWorker()).toBe(true);
	await expect(page).toHaveTitle(/caissa/);
	await expect(page.locator('body > div')).not.toBeEmpty();
});
