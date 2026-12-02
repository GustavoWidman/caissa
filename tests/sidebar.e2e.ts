import { expect, test } from '@playwright/test';

test.describe('the desktop sidebar', () => {
	test.skip(({ isMobile }) => isMobile, 'phones keep the tab bar');
	test.use({ serviceWorkers: 'block' });

	const main = (page: import('@playwright/test').Page) =>
		page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });

	test('is wide from 1200px, narrows to the rail, and keeps that over a reload', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/');
		await expect(main(page).getByRole('link', { name: 'New game' })).toBeVisible();
		await expect(main(page)).toHaveCount(1);
		expect((await main(page).boundingBox())!.width).toBeCloseTo(248, 0);

		await page.getByRole('button', { name: 'Narrow the sidebar' }).click();
		expect((await main(page).boundingBox())!.width).toBeCloseTo(76, 0);
		await page.reload();
		await expect(main(page).getByRole('link', { name: 'New game' })).toBeVisible();
		expect((await main(page).boundingBox())!.width).toBeCloseTo(76, 0);

		await page.getByRole('button', { name: 'Widen the sidebar' }).click();
		expect((await main(page).boundingBox())!.width).toBeCloseTo(248, 0);
	});

	test('is the rail below 1200px, without a way to widen it', async ({ page }) => {
		await page.setViewportSize({ width: 1024, height: 800 });
		await page.goto('/');
		await expect(main(page).getByRole('link', { name: 'Bots' })).toBeVisible();
		expect((await main(page).boundingBox())!.width).toBeCloseTo(76, 0);
		await expect(page.getByRole('button', { name: 'Widen the sidebar' })).toBeHidden();
	});

	test('offers the unfinished game and a rematch of the last bot', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/settings');
		await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
		await expect(page.getByText('Imported 1 game.')).toBeVisible();
		await page.goto('/games');
		await main(page)
			.getByRole('button', { name: /^Rematch Bram/ })
			.click();
		await expect(page).toHaveURL(/\/play\/[^/]+$/);
		await expect(page).toHaveTitle(/vs Bram/);

		await page.goto('/');
		const resume = main(page).getByRole('region', { name: 'Continue' }).getByRole('link');
		await expect(resume).toContainText('Bram');
		await resume.click();
		await expect(page).toHaveURL(/\/play\/[^/]+$/);
	});
});
