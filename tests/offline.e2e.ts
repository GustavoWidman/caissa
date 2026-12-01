import { expect, test, type Page } from '@playwright/test';

function controlled(page: Page): Promise<boolean> {
	return page.evaluate(() => navigator.serviceWorker.controller !== null);
}

test('keeps working offline once the service worker is in control', async ({ page, context }) => {
	await page.goto('/');
	await expect.poll(() => controlled(page), { timeout: 30_000 }).toBe(true);

	await context.setOffline(true);
	const response = await page.reload();

	expect(response?.fromServiceWorker()).toBe(true);
	await expect(page).toHaveTitle(/caissa/);
	await expect(page.locator('body > div')).not.toBeEmpty();
});
