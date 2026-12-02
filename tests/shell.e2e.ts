import { expect, test } from '@playwright/test';

test.describe('the phone shell', () => {
	test.skip(({ isMobile }) => !isMobile, 'the tab bar and nav bar are for phones');
	test.use({ serviceWorkers: 'block' });

	const tabs = (page: import('@playwright/test').Page) =>
		page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });

	test('tapping the current tab scrolls its screen to the top', async ({ page }) => {
		await page.goto('/settings');
		await expect(page.getByRole('button', { name: 'Erase' })).toBeVisible();
		await expect
			.poll(() =>
				page.evaluate(() => {
					window.scrollTo(0, document.body.scrollHeight);
					return window.scrollY;
				})
			)
			.toBeGreaterThan(100);
		await tabs(page).getByRole('link', { name: 'Settings' }).click();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
		await expect(page).toHaveURL(/\/settings$/);
	});

	test('chrome text is not selectable and a pressed control dims', async ({ page }) => {
		await page.goto('/settings');
		const name = page.getByRole('textbox', { name: 'Your name' });
		await expect(name).toBeVisible();
		const selected = () => page.evaluate(() => getSelection()?.toString() ?? '');
		await page.getByRole('heading', { name: 'Settings' }).click({ clickCount: 3 });
		expect(await selected()).toBe('');
		await name.fill('Magnus');
		await name.selectText();
		expect(await name.evaluate((el: HTMLInputElement) => el.selectionEnd)).toBe(6);

		const tab = page.getByRole('link', { name: 'Home' }).filter({ visible: true });
		const box = (await tab.boundingBox())!;
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		expect(await tab.evaluate((el) => getComputedStyle(el).opacity)).toBe('0.6');
		await page.mouse.move(0, 0);
		await page.mouse.up();
	});

	test('a game opens full screen and Back returns to where it came from', async ({ page }) => {
		await page.goto('/settings');
		await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
		await expect(page.getByText('Imported 1 game.')).toBeVisible();

		await page.goto('/games');
		await page.getByRole('link', { name: 'Review', exact: true }).click();
		await expect(page).toHaveURL(/\/review\/e2e-review-game$/);
		await expect(tabs(page)).toHaveCount(0);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/games$/);
		await expect(tabs(page)).toHaveCount(1);

		await page.goto('/play/e2e-review-game');
		await expect(page.getByRole('heading', { name: 'vs Bram' })).toBeVisible();
		await expect(tabs(page)).toHaveCount(0);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/play$/);
	});
});
