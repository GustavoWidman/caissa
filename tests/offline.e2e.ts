import { expect, test, type Page } from '@playwright/test';

/** True once a service worker controls the page and the page is cross-origin isolated. */
function settled(page: Page): Promise<boolean> {
	return page
		.evaluate(() => navigator.serviceWorker.controller !== null && crossOriginIsolated)
		.catch(() => false); // the first install reloads the page mid-evaluation
}

test('becomes isolated on the first visit and keeps working offline', async ({ page, context }) => {
	await page.goto('/');
	await expect.poll(() => settled(page), { timeout: 30_000 }).toBe(true);

	await context.setOffline(true);
	const response = await page.reload();

	expect(response?.fromServiceWorker()).toBe(true);
	await expect(page).toHaveTitle('caissa');
	await expect(page.locator('body > div')).not.toBeEmpty();
	expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});
