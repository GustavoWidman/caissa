import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

/** The CSS transitions and animations running on elements matching `selector`. */
const moving = (page: Page, selector: string) =>
	page.evaluate(
		(selector) =>
			document.getAnimations().filter((animation) => {
				const target = (animation.effect as KeyframeEffect | null)?.target;
				return (
					animation.playState === 'running' &&
					target instanceof Element &&
					target.closest(selector) !== null
				);
			}).length,
		selector
	);

test('a switch in the settings slides to its new state', async ({ page }) => {
	await page.goto('/more/gameplay');
	const toggle = page.locator('.toggle').filter({ hasText: 'Show legal moves' });
	await toggle.click();
	expect(await moving(page, '.toggle')).toBeGreaterThan(0);
});
