import { expect, test, type Page } from '@playwright/test';
import { botReplies, drag, lift, moves, startBotGame, swipe } from './app.ts';

/** The phone's move strip under a finger. */
test.skip(({ isMobile }) => !isMobile, 'the strip is a phone layout');
test.use({ serviceWorkers: 'block' });

const strip = (page: Page) => page.locator('.move-list');
const scrolled = (page: Page) => strip(page).evaluate((el) => el.scrollLeft);

/** How far the current move stands from the middle of the strip, in CSS pixels. */
const offCentre = (page: Page) =>
	strip(page).evaluate((el) => {
		const move = el.querySelector('button.move.current')!.getBoundingClientRect();
		const box = el.getBoundingClientRect();
		return Math.abs(move.left + move.width / 2 - (box.left + box.width / 2));
	});

test('the strip stays where a finger holds it, and centres the move once let go', async ({
	page
}) => {
	await startBotGame(page);
	await drag(page, 'e2e4');
	await botReplies(page, 1);
	const box = (await strip(page).boundingBox())!;
	const finger = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	// A finger on the strip, which it has scrolled to its start.
	await swipe(page, [finger, { x: finger.x + 30, y: finger.y }], { ms: 100, lift: false });
	await strip(page).evaluate((el) => el.scrollTo({ left: 0, behavior: 'instant' }));

	await drag(page, 'g1f3');
	await botReplies(page, 3);
	await page.waitForTimeout(300);
	expect(await scrolled(page), 'held under the finger').toBeLessThanOrEqual(1);

	await lift(page, finger);
	await page.waitForTimeout(400);
	expect(await scrolled(page), 'held for a moment after').toBeLessThanOrEqual(1);
	await expect.poll(() => offCentre(page), { timeout: 4000 }).toBeLessThan(2);
	await expect(moves(page)).toHaveCount(4);
});

test('the strip centres each new move', async ({ page }) => {
	await startBotGame(page);
	await drag(page, 'e2e4');
	await botReplies(page, 1);
	await expect.poll(() => offCentre(page)).toBeLessThan(2);
	await drag(page, 'g1f3');
	await botReplies(page, 3);
	await expect.poll(() => offCentre(page)).toBeLessThan(2);
});
