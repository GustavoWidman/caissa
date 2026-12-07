import { expect, test, type Page } from '@playwright/test';
import {
	homeScreenApp,
	lift,
	open,
	settled,
	squareAt,
	startBotGame,
	swipe,
	type Point
} from './app.ts';

/**
 * The swipe back from the left edge of a pushed screen, which the home screen app draws itself,
 * as iOS draws its own in Safari.
 */
test.skip(({ isMobile }) => !isMobile, 'a swipe from the edge is a phone gesture');
test.use({ serviceWorkers: 'block' });

const Y = 400;
const EDGE: Point = { x: 6, y: Y };

/** Opens More › Appearance, pushed over More from its list. */
async function pushAppearance(page: Page) {
	await open(page, 'more');
	await page.getByRole('link', { name: /^Appearance/ }).click();
	await expect(page).toHaveURL(/\/more\/appearance$/);
	await expect(page.getByRole('heading', { name: 'Appearance' }).first()).toBeVisible();
	await settled(page);
}

/** How far right the screen the swipe moves off is drawn, in CSS pixels. */
const shifted = (page: Page) =>
	page.evaluate(() => {
		const style = getComputedStyle(document.documentElement, '::view-transition-old(root)');
		const x = style.translate.split(' ')[0] || '0';
		return x.endsWith('%') ? (Number.parseFloat(x) * innerWidth) / 100 : Number.parseFloat(x);
	});

test.describe('in the home screen app', () => {
	test.beforeEach(({ page }) => homeScreenApp(page));

	test('a swipe past a third of the screen goes back', async ({ page }) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 220, y: Y }], { ms: 400 });
		await expect(page).toHaveURL(/\/more$/);
		await settled(page);
		await expect(page.getByRole('heading', { name: 'More' }).first()).toBeVisible();
	});

	test('the screen follows the finger, over the screen beneath', async ({ page }) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 126, y: Y }], { ms: 300, lift: false });
		// The screen beneath is the one the swipe goes back to, already in place under it.
		await expect(page).toHaveURL(/\/more$/);
		await expect(page.locator('html')).toHaveAttribute('data-navigation', 'swipe');
		expect(Math.abs((await shifted(page)) - 120)).toBeLessThan(4);
		// Held, then let go short of a third of the way: the screen slides back and stays.
		await page.waitForTimeout(200);
		await lift(page, { x: 126, y: Y });
		await settled(page);
		await expect(page).toHaveURL(/\/more\/appearance$/);
	});

	test('a short, slow swipe slides back and stays', async ({ page }) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 90, y: Y }], { ms: 500 });
		await settled(page);
		await expect(page).toHaveURL(/\/more\/appearance$/);
		await expect(page.getByRole('heading', { name: 'Appearance' }).first()).toBeVisible();
		// The screen is the live one again, which takes taps.
		await page.getByRole('radio', { name: 'Dark' }).first().tap();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	});

	test('a short flick goes back', async ({ page }) => {
		await pushAppearance(page);
		await swipe(page, [EDGE, { x: 80, y: Y }], { ms: 60 });
		await expect(page).toHaveURL(/\/more$/);
		await settled(page);
	});

	test('a press away from the edge, or straight down, scrolls and goes nowhere', async ({
		page
	}) => {
		await pushAppearance(page);
		await swipe(page, [
			{ x: 60, y: Y },
			{ x: 300, y: Y }
		]);
		await swipe(page, [EDGE, { x: 10, y: Y + 200 }]);
		await page.waitForTimeout(400);
		await expect(page).toHaveURL(/\/more\/appearance$/);
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	});

	test('a board under the finger keeps the press', async ({ page }) => {
		await startBotGame(page);
		const a1 = await squareAt(page, 'a1');
		const from = { x: Math.max(2, a1.x - 20), y: a1.y };
		await swipe(page, [from, { x: from.x + 200, y: from.y }]);
		await page.waitForTimeout(400);
		await expect(page).toHaveURL(/\/play\/[^/?]+$/);
	});
});

test('in Safari the swipe is left to the browser', async ({ page }) => {
	await page.setViewportSize({ width: 402, height: 812 });
	await pushAppearance(page);
	await swipe(page, [EDGE, { x: 220, y: Y }], { ms: 400 });
	await page.waitForTimeout(400);
	await expect(page).toHaveURL(/\/more\/appearance$/);
});
