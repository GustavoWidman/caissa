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

/** Records the motion of every view transition the page starts, as `data-navigation` names it. */
async function recordTransitions(page: Page) {
	await page.addInitScript(() => {
		const recorded = window as unknown as { motions: string[] };
		recorded.motions = [];
		const start = document.startViewTransition?.bind(document);
		if (!start) return;
		document.startViewTransition = ((update: ViewTransitionUpdateCallback) => {
			recorded.motions.push(document.documentElement.dataset.navigation ?? '');
			return start(update);
		}) as typeof document.startViewTransition;
	});
	return () => page.evaluate(() => (window as unknown as { motions: string[] }).motions);
}

const settled = (page: Page) => expect(page.locator('html')).not.toHaveAttribute('data-navigation');

const section = (page: Page, name: string) =>
	page
		.getByRole('navigation', { name: 'Main' })
		.filter({ visible: true })
		.getByRole('link', { name, exact: true })
		.click();

test('a switch in the settings slides to its new state', async ({ page }) => {
	await page.goto('/more/gameplay');
	const toggle = page.locator('.toggle').filter({ hasText: 'Show legal moves' });
	await toggle.click();
	expect(await moving(page, '.toggle')).toBeGreaterThan(0);
});

test('moving to another section cross-fades the screens', async ({ page }) => {
	const motions = await recordTransitions(page);
	await page.goto('/');
	await section(page, 'Puzzles');
	await expect(page).toHaveURL(/\/puzzles$/);
	await settled(page);
	await section(page, 'More');
	await expect(page).toHaveURL(/\/more$/);
	await settled(page);
	expect(await motions()).toEqual(['fade', 'fade']);
});

test('a pushed screen slides in on a phone and shifts in beside the sidebar', async ({
	page,
	isMobile
}) => {
	const motions = await recordTransitions(page);
	await page.goto('/more');
	await page
		.getByRole('main')
		.getByRole('link', { name: /^Appearance/ })
		.click();
	await expect(page).toHaveURL(/\/more\/appearance$/);
	await settled(page);
	await page.goBack();
	await expect(page).toHaveURL(/\/more$/);
	await settled(page);
	expect(await motions()).toEqual(isMobile ? ['slide', 'slide-back'] : ['shift', 'shift-back']);
});

test('under reduced motion the screen changes at once', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const motions = await recordTransitions(page);
	await page.goto('/');
	await section(page, 'Puzzles');
	await expect(page).toHaveURL(/\/puzzles$/);
	await page.goto('/more');
	await page
		.getByRole('main')
		.getByRole('link', { name: /^Appearance/ })
		.click();
	await expect(page).toHaveURL(/\/more\/appearance$/);
	expect(await motions()).toEqual([]);
});

test("a review's move by move is a step pushed over its summary", async ({ page, isMobile }) => {
	test.setTimeout(240_000);
	const motions = await recordTransitions(page);
	await page.goto('/more/data');
	await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
	await expect(page.getByText('Imported 1 game.')).toBeVisible();
	await page.goto('/review/e2e-review-game');
	const start = page.getByRole('button', { name: 'Start review' });
	await expect(start).toBeEnabled({ timeout: 180_000 });
	await start.click();
	await expect(page).toHaveURL(/\/review\/e2e-review-game\?step=moves$/);
	await expect(page.getByRole('button', { name: 'Next move' })).toBeVisible();
	await settled(page);
	if (isMobile) await page.getByRole('button', { name: 'Back' }).click();
	else await page.goBack();
	await expect(page).toHaveURL(/\/review\/e2e-review-game$/);
	await expect(start).toBeVisible();
	await settled(page);
	expect(await motions()).toEqual(isMobile ? ['slide', 'slide-back'] : ['shift', 'shift-back']);
});
