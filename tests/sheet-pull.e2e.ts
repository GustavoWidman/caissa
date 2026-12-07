import { expect, test, type Page } from '@playwright/test';
import { clickTool, open, settled, swipe, type Point } from './app.ts';

/** Pulling a phone's sheet down to close it, by its top or by its content. */
test.skip(({ isMobile }) => !isMobile, 'a pulled sheet is a phone gesture');
test.use({ serviceWorkers: 'block' });

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Analysis' });

/** Opens the analysis board's menu sheet, and gives a point on its content. */
async function openMenu(page: Page): Promise<Point> {
	await open(page, 'analysis');
	await settled(page);
	await page.getByRole('button', { name: 'More', exact: true }).click();
	await expect(sheet(page)).toBeVisible();
	// The sheet has finished rising.
	await expect
		.poll(() =>
			sheet(page)
				.locator('.panel')
				.evaluate((el) => el.getAnimations().length)
		)
		.toBe(0);
	const box = (await sheet(page).getByRole('button', { name: 'Load', exact: true }).boundingBox())!;
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const down = (at: Point, by: number): Point => ({ x: at.x, y: at.y + by });

test('a flick down on the content closes the sheet', async ({ page }) => {
	const at = await openMenu(page);
	await swipe(page, [at, down(at, 40)], { ms: 50 });
	await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('a pull down on the content past the mark closes the sheet', async ({ page }) => {
	const at = await openMenu(page);
	await swipe(page, [at, down(at, 160)], { ms: 600 });
	await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('a short, slow pull lets the sheet settle back, open', async ({ page }) => {
	const at = await openMenu(page);
	await swipe(page, [at, down(at, 40)], { ms: 600 });
	await page.waitForTimeout(400);
	await expect(sheet(page)).toBeVisible();
	await expect(sheet(page).locator('.panel')).not.toHaveCSS('translate', /px/);
});

test('content scrolled down scrolls rather than pulls', async ({ page }) => {
	await openMenu(page);
	// A screen short enough that the menu scrolls in its sheet.
	await page.setViewportSize({ width: 390, height: 200 });
	const body = sheet(page).locator('.body');
	await body.evaluate((el) => (el.scrollTop = 20));
	const box = (await body.boundingBox())!;
	const at = { x: box.x + box.width / 2, y: box.y + 10 };
	await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
	await swipe(page, [at, down(at, 160)], { ms: 100 });
	await page.waitForTimeout(400);
	await expect(sheet(page)).toBeVisible();
});

test('a pull down by the heading closes the sheet', async ({ page }) => {
	await openMenu(page);
	const box = (await sheet(page).getByRole('heading', { name: 'Analysis' }).boundingBox())!;
	const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await swipe(page, [at, down(at, 160)], { ms: 600 });
	await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('a tap on a control in the sheet still works', async ({ page }) => {
	await openMenu(page);
	await clickTool(page, 'Load');
	await expect(page.getByRole('dialog', { name: 'Load a position' })).toBeVisible();
});
