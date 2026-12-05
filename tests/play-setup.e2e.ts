import { expect, test, type Page } from '@playwright/test';
import { botTile, open, settled } from './app.ts';

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 900;

test.describe('on a phone', () => {
	test.beforeEach(({ page }) => test.skip(!isPhone(page), 'phone layout'));

	test('picking a bot raises the bar, and Choose opens the options', async ({ page }) => {
		await open(page, 'play');
		await botTile(page, 'Bram').click();
		await expect(botTile(page, 'Bram')).toHaveAttribute('aria-checked', 'true');

		const bar = page.getByRole('group', { name: 'Selected opponent' });
		await expect(bar).toBeInViewport();
		await expect(bar).toContainText('Bram');
		await expect(bar).toContainText('Good luck, have fun.');

		await bar.getByRole('button', { name: 'Choose' }).click();
		await expect(page).toHaveURL(/[?&]opponent=bram&step=options$/);
		await expect(page.getByRole('radiogroup', { name: 'Colour' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Play Bram' })).toBeInViewport();
		await expect(botTile(page, 'Bram')).toBeHidden();
	});

	test('the back gesture returns to the grid with the bot still picked', async ({ page }) => {
		await open(page, 'play');
		await botTile(page, 'Noor').click();
		await page.getByRole('button', { name: 'Choose' }).click();
		await expect(page).toHaveURL(/step=options/);

		await page.goBack();
		await expect(page).toHaveURL(/\/play\?opponent=noor$/);
		await expect(botTile(page, 'Noor')).toHaveAttribute('aria-checked', 'true');
		await expect(page.getByRole('button', { name: 'Choose' })).toBeInViewport();
	});

	test('the back button returns to the grid', async ({ page }) => {
		await open(page, 'play', { opponent: 'felix', step: 'options' });
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page).toHaveURL(/\/play\?opponent=felix$/);
		await expect(botTile(page, 'Felix')).toHaveAttribute('aria-checked', 'true');
	});

	test('a friend on this device opens their options, and Back returns to Play', async ({
		page
	}) => {
		await open(page, 'play');
		await page.getByRole('button', { name: /^A friend on this device/ }).click();
		await expect(page).toHaveURL(/[?&]opponent=friend&step=options$/);
		await expect(page.getByRole('heading', { name: 'New game' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Start' })).toBeInViewport();
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page.getByRole('heading', { name: 'Play' })).toBeVisible();
	});

	test('Play on the options starts a game', async ({ page }) => {
		await open(page, 'play', { opponent: 'pip', step: 'options' });
		await page.getByRole('button', { name: 'Play Pip' }).click();
		await expect(page).toHaveURL(/\/play\/[^/?]+$/);
		await expect(page.locator('cg-board')).toBeVisible();
	});
});

test.describe('on a desktop', () => {
	test.beforeEach(({ page }) => test.skip(isPhone(page), 'desktop layout'));

	for (const size of [
		{ width: 1440, height: 900 },
		{ width: 1280, height: 720 }
	]) {
		test(`at ${size.width}×${size.height} Custom adds no scroll area and Play stays on screen`, async ({
			page
		}) => {
			await page.setViewportSize(size);
			await open(page, 'play', { opponent: 'bram' });
			const play = page.getByRole('button', { name: 'Play Bram' });
			await expect(play).toBeInViewport({ ratio: 1 });

			await page.getByRole('radio', { name: 'Custom' }).click();
			await expect(page.getByRole('switch', { name: 'Coach' })).toBeAttached();
			await expect(play).toBeInViewport({ ratio: 1 });

			const scrollers = await page.locator('main').evaluate((main) =>
				[...main.querySelectorAll('*')]
					.filter((el) => {
						const { overflowX, overflowY } = getComputedStyle(el);
						return /auto|scroll/.test(overflowX + overflowY);
					})
					.map((el) => el.className)
			);
			expect(scrollers).toEqual([]);
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
			).toBe(true);
		});
	}

	test('the options sit beside the grid and Play starts a game', async ({ page }) => {
		await open(page, 'play');
		await botTile(page, 'Otto').click();
		await expect(page).toHaveURL(/opponent=otto/);
		const options = page.getByRole('region', { name: 'Game options' });
		await expect(options).toContainText('Leave a piece hanging. I dare you.');
		await expect(page.getByRole('button', { name: 'Choose' })).toBeHidden();
		await options.getByRole('button', { name: 'Play Otto' }).click();
		await expect(page).toHaveURL(/\/play\/[^/?]+$/);
	});
});

test('arrow keys move through the bots and Enter goes on', async ({ page }) => {
	await open(page, 'play', { opponent: 'pip' });
	await botTile(page, 'Pip').focus();
	await page.keyboard.press('ArrowRight');
	await expect(botTile(page, 'Tobi')).toBeFocused();
	await expect(botTile(page, 'Tobi')).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('ArrowLeft');
	await expect(botTile(page, 'Pip')).toBeFocused();
	await page.keyboard.press('Enter');
	if (isPhone(page)) await expect(page).toHaveURL(/opponent=pip&step=options$/);
	else await expect(page).toHaveURL(/\/play\/[^/?]+$/);
});

test('the bots come grouped by rating band, each named, with its range', async ({ page }) => {
	await open(page, 'play');
	const grid = page.getByRole('radiogroup', { name: 'Opponent' });
	const bands = grid.getByRole('heading');
	await expect(bands).toHaveText([
		'Beginner 250–550',
		'Novice 600–900',
		'Intermediate 1000–1300',
		'Advanced 1400–1700',
		'Expert 1800–2000',
		'Master 2100–2300',
		'Grandmaster 2400–2700',
		'Superhuman 2800+'
	]);
	await expect(grid.getByRole('radio')).toHaveCount(49);
});

test('the Rated badge shows beside unaided assists against a bot', async ({ page }) => {
	await open(page, 'play', { opponent: 'bram', step: 'options' });
	await page.getByRole('radio', { name: 'Friendly' }).click();
	await expect(page.getByText('Rated', { exact: true })).toBeHidden();
	await page.getByRole('radio', { name: 'Challenge' }).click();
	await expect(page.getByText('Rated', { exact: true })).toBeVisible();
});

test('a back gesture while the options slide in returns to the grid', async ({ page }) => {
	test.skip(!isPhone(page), 'the options are a step of their own on a phone');
	await open(page, 'play');
	await botTile(page, 'Noor').click();
	await expect(botTile(page, 'Noor')).toHaveAttribute('aria-checked', 'true');
	// Back the moment the options enter history, while their screen is still on its way.
	await page.evaluate(() => {
		const push = history.pushState.bind(history);
		history.pushState = (...args) => {
			push(...args);
			history.pushState = push;
			setTimeout(() => history.back());
		};
	});
	await page.getByRole('button', { name: 'Choose' }).click();
	await settled(page);
	// Long enough for the options, had they been left behind, to come up late.
	await page.waitForTimeout(500);
	await expect(page).toHaveURL(/\/play\?opponent=noor$/);
	await expect(botTile(page, 'Noor')).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByRole('button', { name: 'Choose' })).toBeInViewport();
});
