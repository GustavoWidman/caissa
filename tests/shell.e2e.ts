import { expect, test, type Page } from '@playwright/test';
import {
	drag,
	homeScreenApp,
	importGame,
	moves,
	open,
	openGame,
	openReview,
	REVIEW_GAME_ID,
	settled,
	startBotGame,
	swipe
} from './app.ts';

const tabs = (page: Page) =>
	page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });

/** The screen's heading, which a phone shows in the nav bar of a pushed screen. */
const heading = (page: Page, name: string) =>
	page.getByRole('heading', { name, exact: true }).filter({ visible: true });

test.describe('the phone shell', () => {
	test.skip(({ isMobile }) => !isMobile, 'the tab bar and nav bar are for phones');
	test.use({ serviceWorkers: 'block' });

	test('has four tabs, and Play opens over Home without them', async ({ page }) => {
		await open(page, 'home');
		await expect(tabs(page).getByRole('link')).toHaveText(['Home', 'Puzzles', 'Analysis', 'More']);
		await page.getByRole('link', { name: 'Play', exact: true }).click();
		await expect(page).toHaveURL(/\/play$/);
		await expect(heading(page, 'Play')).toBeVisible();
		await expect(tabs(page)).toHaveCount(0);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/$/);
		await expect(tabs(page)).toHaveCount(1);
	});

	test('More lists its screens, each pushed over it without the tab bar', async ({ page }) => {
		await open(page, 'more');
		const rows = [
			'Profile',
			'Account',
			'Appearance',
			'Gameplay',
			'Assists in new games',
			'Data',
			'About'
		];
		await expect(page.getByRole('main').getByRole('link')).toHaveText(
			rows.map((row) => new RegExp(`^\\s*${row}`))
		);
		for (const row of rows) {
			await page
				.getByRole('main')
				.getByRole('link', { name: new RegExp(`^${row}`) })
				.click();
			await expect(heading(page, row)).toBeVisible();
			await expect(tabs(page)).toHaveCount(0);
			await settled(page);
			await page.getByRole('button', { name: 'Back' }).click();
			await expect(page).toHaveURL(/\/more$/);
			await expect(tabs(page)).toHaveCount(1);
			await settled(page);
		}
	});

	test('a phone sees no board on a settings screen without a choice it shows', async ({ page }) => {
		for (const screen of ['more', 'gameplay', 'profile', 'data', 'account'] as const) {
			await open(page, screen);
			await expect(page.getByRole('main')).not.toBeEmpty();
			await expect(page.locator('cg-board')).toHaveCount(0);
		}
		await open(page, 'gameplay');
		await expect(page.getByText('Show legal moves')).toBeVisible();
		await expect(page.getByText('Type moves with the keyboard')).toHaveCount(0);
		await expect(page.getByText(/^Draw with left click/)).toHaveCount(0);
	});

	test('tapping the current tab scrolls its screen to the top', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 420 });
		await open(page, 'more');
		await expect(page.getByRole('link', { name: 'About' })).toBeAttached();
		await expect
			.poll(() =>
				page.evaluate(() => {
					window.scrollTo(0, document.body.scrollHeight);
					return window.scrollY;
				})
			)
			.toBeGreaterThan(100);
		await tabs(page).getByRole('link', { name: 'More' }).click();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
		await expect(page).toHaveURL(/\/more$/);
	});

	test('each tab keeps its scroll position', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 420 });
		await open(page, 'more');
		await expect(page.getByRole('link', { name: 'About' })).toBeAttached();
		const scrolled = await page.evaluate(() => {
			window.scrollTo(0, document.body.scrollHeight);
			return window.scrollY;
		});
		expect(scrolled).toBeGreaterThan(100);
		await tabs(page).getByRole('link', { name: 'Home' }).click();
		await expect(page).toHaveURL(/\/$/);
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
		await tabs(page).getByRole('link', { name: 'More' }).click();
		await expect(page).toHaveURL(/\/more$/);
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
	});

	test('chrome text is not selectable and a pressed control dims', async ({ page }) => {
		await open(page, 'more');
		const selected = () => page.evaluate(() => getSelection()?.toString() ?? '');
		await page.getByRole('heading', { name: 'More' }).click({ clickCount: 3 });
		expect(await selected()).toBe('');
		await open(page, 'profile');
		const name = page.getByRole('textbox', { name: 'Your name' });
		await name.fill('Magnus');
		await name.selectText();
		expect(await name.evaluate((el: HTMLInputElement) => el.selectionEnd)).toBe(6);

		await open(page, 'more');
		const tab = tabs(page).getByRole('link', { name: 'Home' });
		const box = (await tab.boundingBox())!;
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		expect(await tab.evaluate((el) => getComputedStyle(el).opacity)).toBe('0.8');
		await page.mouse.move(0, 0);
		await page.mouse.up();
	});

	test('a game opens full screen and Back returns to where it came from', async ({ page }) => {
		await importGame(page);
		await open(page, 'home');
		await page.getByRole('link', { name: 'Review', exact: true }).click();
		await expect(page).toHaveURL(/\/review\/e2e-review-game$/);
		await expect(tabs(page)).toHaveCount(0);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/$/);
		await expect(tabs(page)).toHaveCount(1);

		await openGame(page, REVIEW_GAME_ID);
		await expect(page.getByRole('heading', { name: 'vs Bram' })).toBeVisible();
		await expect(tabs(page)).toHaveCount(0);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/play$/);
	});

	test('View all games opens the games over Home', async ({ page }) => {
		await importGame(page);
		await open(page, 'home');
		await page.getByRole('link', { name: 'View all games' }).click();
		await expect(page).toHaveURL(/\/games$/);
		await expect(heading(page, 'Games')).toBeVisible();
		await expect(tabs(page)).toHaveCount(0);
		await settled(page);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/$/);
		await expect(tabs(page)).toHaveCount(1);
	});

	test('a swipe back the browser animated itself does not slide the screen out again', async ({
		page
	}) => {
		await importGame(page);
		await open(page, 'home');
		await page.evaluate(() => {
			const start = document.startViewTransition.bind(document);
			const counted = window as unknown as { slides: number };
			counted.slides = 0;
			document.startViewTransition = (update) => {
				counted.slides++;
				return start(update);
			};
		});
		const slides = () => page.evaluate(() => (window as unknown as { slides: number }).slides);
		const review = page.getByRole('link', { name: 'Review', exact: true });

		await review.click();
		await expect(page).toHaveURL(/\/review\/e2e-review-game$/);
		await settled(page);
		expect(await slides()).toBe(1);

		// A swipe, which Safari has animated by the time the page hears of it.
		await page.evaluate(() =>
			Object.defineProperty(PopStateEvent.prototype, 'hasUAVisualTransition', {
				configurable: true,
				get: () => true
			})
		);
		await page.goBack();
		await expect(page).toHaveURL(/\/$/);
		await settled(page);
		await expect(tabs(page)).toHaveCount(1);
		expect(await slides()).toBe(1);

		// The Back button, which only the app animates.
		await page.evaluate(
			() =>
				delete (PopStateEvent.prototype as { hasUAVisualTransition?: boolean })
					.hasUAVisualTransition
		);
		await review.click();
		await expect(page).toHaveURL(/\/review\/e2e-review-game$/);
		await settled(page);
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/$/);
		await settled(page);
		await expect(tabs(page)).toHaveCount(1);
		expect(await slides()).toBe(3);
	});

	test('a swipe from the left edge of the home screen app is left to iOS', async ({ page }) => {
		await homeScreenApp(page);
		await open(page, 'more');
		await page
			.getByRole('main')
			.getByRole('link', { name: /^About/ })
			.click();
		await expect(heading(page, 'About')).toBeVisible();
		await settled(page);
		await page.evaluate(() => {
			const counted = window as unknown as { transitions: number };
			counted.transitions = 0;
			const start = document.startViewTransition.bind(document);
			document.startViewTransition = (update) => {
				counted.transitions++;
				return start(update);
			};
		});

		// iOS draws the swipe and steps back through the history itself: the page only hears
		// the touches, and draws nothing of its own.
		await swipe(page, [
			{ x: 6, y: 400 },
			{ x: 260, y: 400 }
		]);
		await page.waitForTimeout(500);
		await expect(page).toHaveURL(/\/more\/about$/);
		await expect(heading(page, 'About')).toBeVisible();
		expect(
			await page.evaluate(() => (window as unknown as { transitions: number }).transitions)
		).toBe(0);
	});
});

test.describe('Home', () => {
	test.use({ serviceWorkers: 'block' });

	test('does not scroll when its content fits', async ({ page }) => {
		await open(page, 'home');
		await expect(page.getByText(/^The games you finish show up here/)).toBeVisible();
		const overflow = () =>
			page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
		expect(await overflow()).toBeLessThanOrEqual(0);
		await importGame(page);
		await open(page, 'home');
		await expect(page.getByRole('link', { name: 'View all games' })).toBeVisible();
		expect(await overflow()).toBeLessThanOrEqual(0);
	});

	test('lists a finished game and offers the unfinished one to continue', async ({ page }) => {
		test.setTimeout(240_000);
		await importGame(page);
		await open(page, 'home');
		const recent = page.getByRole('region', { name: 'Recent games' });
		await expect(recent).toContainText('Bram');
		await expect(recent).toContainText('Lost');
		await expect(recent.getByTitle('Your accuracy')).toHaveCount(0);
		await openReview(page);
		await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/, { timeout: 180_000 });
		await expect(page.getByRole('status')).toHaveCount(0, { timeout: 60_000 });
		await page.goBack();
		await expect(page).toHaveURL(/\/$/);
		await expect(recent.getByTitle('Your accuracy')).toHaveText(/^\d+\.\d$/);

		await startBotGame(page, 'Pip', { colour: 'White' });
		const game = new URL(page.url()).pathname;
		await drag(page, 'e2e4');
		await expect(moves(page)).not.toHaveCount(0);

		await open(page, 'home');
		const resume = page.getByRole('region', { name: 'Continue' }).getByRole('link');
		await expect(resume).toContainText('Pip');
		await resume.click();
		await expect(page).toHaveURL(new RegExp(`${game}$`));
	});
});

test('/settings opens More', async ({ page }) => {
	await page.goto('/settings');
	await expect(page).toHaveURL(/\/more$/);
	await expect(heading(page, 'More')).toBeVisible();
});
