import { expect, test, type Page } from '@playwright/test';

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
		await expect(main(page).getByRole('link', { name: 'Play', exact: true })).toBeVisible();
		await expect(main(page)).toHaveCount(1);
		expect((await main(page).boundingBox())!.width).toBeCloseTo(248, 0);

		await page.getByRole('button', { name: 'Narrow the sidebar' }).click();
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
		expect((await main(page).boundingBox())!.width).toBeCloseTo(76, 0);
		await page.reload();
		await expect(main(page).getByRole('link', { name: 'Play', exact: true })).toBeVisible();
		expect((await main(page).boundingBox())!.width).toBeCloseTo(76, 0);

		await page.getByRole('button', { name: 'Widen the sidebar' }).click();
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
		expect((await main(page).boundingBox())!.width).toBeCloseTo(248, 0);
	});

	test('is the rail below 1200px, without a way to widen it', async ({ page }) => {
		await page.setViewportSize({ width: 1024, height: 800 });
		await page.goto('/');
		await expect(main(page).getByRole('link', { name: 'Puzzles' })).toBeVisible();
		expect((await main(page).boundingBox())!.width).toBeCloseTo(76, 0);
		await expect(page.getByRole('button', { name: 'Widen the sidebar' })).toBeHidden();
	});

	test("holds Play and the four sections, and lights a pushed screen's section", async ({
		page
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto('/more/data');
		await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
		await expect(page.getByText('Imported 1 game.')).toBeVisible();
		const links = main(page).getByRole('list').getByRole('link');
		await expect(links).toHaveText(['Home', 'Puzzles', 'Analysis', 'More']);
		await expect(main(page).getByRole('link', { name: 'More', exact: true })).toHaveAttribute(
			'aria-current',
			'page'
		);

		await main(page).getByRole('link', { name: 'Play', exact: true }).click();
		await expect(page).toHaveURL(/\/play$/);
		// Play is where the sidebar's Play button leads, so the button is the current place.
		await expect(main(page).getByRole('link', { name: 'Play', exact: true })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(main(page).locator('[aria-current="page"]')).toHaveCount(1);
		// No counts or ratings fill in once the games have loaded.
		await page.reload();
		await expect(page.getByRole('heading', { name: 'Play' })).toBeVisible();
		await expect(main(page)).not.toContainText(/\d/);
	});
});

test.describe('a pull past either end of the page', () => {
	test.skip(({ isMobile }) => isMobile, 'phones keep the tab bar');
	test.skip(({ browserName }) => browserName !== 'chromium', 'the pull is a touch sent by the CDP');
	test.use({ serviceWorkers: 'block', hasTouch: true, viewport: { width: 1440, height: 900 } });

	test("uncovers the sidebar's colour beside it, wide or narrowed", async ({ page, context }) => {
		await page.goto('/play');
		await expect(page.getByRole('radio', { name: /^Pip\b/ })).toBeVisible();
		const cdp = await context.newCDPSession(page);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
			cdp.send('Input.dispatchTouchEvent', {
				type,
				touchPoints: type === 'touchEnd' ? [] : [{ x: 700, y }]
			});
		const sidebar = page.getByRole('navigation', { name: 'Main' }).filter({ visible: true });

		for (const narrowed of [false, true]) {
			if (narrowed) await page.getByRole('button', { name: 'Narrow the sidebar' }).click();
			const surface = rgb(await sidebar.evaluate((el) => getComputedStyle(el).backgroundColor));
			for (const edge of ['top', 'bottom'] as const) {
				await page.evaluate((top) => window.scrollTo(0, top ? 0 : 1e6), edge === 'top');
				// The band along the edge, which the pull moves, and the row at the very edge.
				const band = { x: 0, y: edge === 'top' ? 0 : 820, width: 1440, height: 80 };
				const row = { x: 0, y: edge === 'top' ? 1 : 898, width: 1440, height: 1 };
				const resting = await page.screenshot({ clip: band });
				// A finger held after dragging past the edge keeps the page pulled away from it.
				const [from, to] = edge === 'top' ? [300, 700] : [700, 300];
				await touch('touchStart', from);
				for (let i = 1; i <= 20; i++) await touch('touchMove', from + ((to - from) * i) / 20);
				await expect
					.poll(async () => (await page.screenshot({ clip: band })).equals(resting))
					.toBe(false);
				const column = await pixel(page, await page.screenshot({ clip: row }), 10);
				expect(column, `${edge}, ${narrowed ? 'rail' : 'wide'}`).toEqual(surface);
				await touch('touchEnd', to);
			}
		}
	});
});

const rgb = (css: string) => css.match(/\d+/g)!.slice(0, 3).map(Number);

/** The colour at x in the first row of a screenshot, as [r, g, b]. */
function pixel(page: Page, png: Buffer, x: number): Promise<number[]> {
	return page.evaluate(
		async ({ data, x }) => {
			const image = new Image();
			image.src = `data:image/png;base64,${data}`;
			await image.decode();
			const canvas = new OffscreenCanvas(image.width, image.height);
			const context = canvas.getContext('2d')!;
			context.drawImage(image, 0, 0);
			return [...context.getImageData(x, 0, 1, 1).data.slice(0, 3)];
		},
		{ data: png.toString('base64'), x }
	);
}

test.describe('the sidebar narrowing to the rail', () => {
	test.skip(({ isMobile }) => isMobile, 'phones keep the tab bar');
	test.use({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });

	test('eases to its width and back, with a board holding its place in the screen', async ({
		page
	}) => {
		// Notes the motion of every screen transition the page starts.
		await page.addInitScript(() => {
			const start = document.startViewTransition.bind(document);
			(window as unknown as { motions: string[] }).motions = [];
			document.startViewTransition = ((update: () => void) => {
				const transition = start(update);
				(window as unknown as { motions: string[] }).motions.push(
					document.documentElement.dataset.navigation ?? ''
				);
				return transition;
			}) as typeof document.startViewTransition;
		});
		await page.goto('/analysis');
		const board = page.locator('cg-board');
		await expect(board).toBeVisible();
		const motions = () => page.evaluate(() => (window as unknown as { motions: string[] }).motions);
		const before = await motions();

		await page.getByRole('button', { name: 'Narrow the sidebar' }).click();
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
		const narrowed = (await board.boundingBox())!;
		await page.getByRole('button', { name: 'Widen the sidebar' }).click();
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');

		expect((await motions()).slice(before.length)).toEqual(['sidebar', 'sidebar']);
		expect(narrowed.y).toBeCloseTo((await board.boundingBox())!.y, 0);
	});
});
