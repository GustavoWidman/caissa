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

		// A game is kept, and offered to continue, from its first move. Until then Back reopens it.
		const home = main(page).getByRole('link', { name: 'Home', exact: true });
		const resume = main(page).getByRole('region', { name: 'Continue' }).getByRole('link');
		await home.click();
		await expect(page).toHaveURL(/\/$/);
		await expect(resume).toHaveCount(0);
		await page.goBack();
		await expect(page.locator('cg-board')).toBeVisible();
		const board = (await page.locator('cg-board').boundingBox())!;
		const square = (file: number, rank: number) => ({
			x: board.x + (file + 0.5) * (board.width / 8),
			y: board.y + (7.5 - rank) * (board.height / 8)
		});
		for (const at of [square(4, 1), square(4, 3)]) await page.mouse.click(at.x, at.y);
		await expect(page.locator('.move-list button.move')).not.toHaveCount(0);

		await home.click();
		await expect(resume).toContainText('Bram');
		await resume.click();
		await expect(page).toHaveURL(/\/play\/[^/]+$/);
	});
});

test.describe('a pull past either end of the page', () => {
	test.skip(({ isMobile }) => isMobile, 'phones keep the tab bar');
	test.skip(({ browserName }) => browserName !== 'chromium', 'the pull is a touch sent by the CDP');
	test.use({ serviceWorkers: 'block', hasTouch: true, viewport: { width: 1440, height: 900 } });

	test("uncovers the sidebar's colour beside it, wide or narrowed", async ({ page, context }) => {
		await page.goto('/settings');
		await expect(page.getByRole('button', { name: 'Erase' })).toBeVisible();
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
