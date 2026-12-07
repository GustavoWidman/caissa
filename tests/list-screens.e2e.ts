import { expect, test } from '@playwright/test';
import { open } from './app.ts';

test.use({ serviceWorkers: 'block' });

test('the offline link on the puzzles hub opens the Data screen, where Download is', async ({
	page
}) => {
	await open(page, 'puzzles');
	await page.getByRole('link', { name: 'Save every puzzle for offline play' }).click();
	await expect(page).toHaveURL(/\/more\/data$/);
	await expect(page.getByRole('button', { name: /^Download/ })).toBeVisible();
});

test.describe('on a wider screen', () => {
	test.skip(({ isMobile }) => isMobile, 'the column is for screens beside a sidebar');

	/** Lists and settings read in the column; Home and Puzzles lay out cards across the screen. */
	const SHAPES = {
		column: ['games', 'more', 'data', 'account', 'link'],
		wide: ['home', 'puzzles']
	} as const;

	for (const [width, height] of [
		[1440, 900],
		[1280, 800],
		[1024, 768]
	] as const)
		for (const [shape, screens] of Object.entries(SHAPES))
			test(`${shape} screens share one width, centred beside the sidebar, at ${width}`, async ({
				page
			}) => {
				await page.setViewportSize({ width, height });
				const columns = new Set<string>();
				for (const screen of screens) {
					await open(page, screen);
					const heading = page.getByRole('heading', { level: 1 }).filter({ visible: true });
					await expect(heading).toBeVisible();
					const main = (await page.getByRole('main').boundingBox())!;
					const column = page.locator('main .page', { has: page.locator('h1') });
					const content = (await column.boundingBox())!;
					const gaps = [content.x - main.x, main.x + main.width - content.x - content.width];
					expect(Math.abs(gaps[0]! - gaps[1]!), `${screen} is centred`).toBeLessThanOrEqual(1);
					columns.add(`${Math.round(content.x)}-${Math.round(content.width)}`);
				}
				expect([...columns]).toHaveLength(1);
			});
});

test('the headings over tiles line up with the tiles', async ({ page }) => {
	for (const [screen, title, group] of [
		['play', 'Bots', 'Opponent'],
		['puzzles', 'Theme', 'Theme']
	] as const) {
		await open(page, screen);
		const heading = page.getByRole('heading', { name: title, exact: true });
		const tile = page.getByRole('radiogroup', { name: group }).getByRole('radio').first();
		await expect(tile).toBeVisible();
		const [h, t] = [(await heading.boundingBox())!, (await tile.boundingBox())!];
		expect(Math.round(h.x), `${title} on ${screen}`).toBe(Math.round(t.x));
	}
});

test('every bot tile shows its whole description at desktop widths', async ({ page, isMobile }) => {
	test.skip(isMobile, 'a phone shows the names only');
	for (const width of [1440, 1280, 1024]) {
		await page.setViewportSize({ width, height: 800 });
		await open(page, 'play');
		const blurbs = page.getByRole('radiogroup', { name: 'Opponent' }).locator('.blurb');
		await expect(blurbs.first()).toBeVisible();
		const cut = await blurbs.evaluateAll((all) =>
			all.filter((b) => b.scrollHeight > b.clientHeight + 1).map((b) => b.textContent)
		);
		expect(cut, `at ${width}`).toEqual([]);
	}
});

test('the two link screens name each other by the titles they carry', async ({ page }) => {
	await open(page, 'link');
	await expect(page.getByText('open More › Account › Link another device.')).toBeVisible();
	await open(page, 'code');
	await expect(page).toHaveTitle(/^Link another device/);
	await page.getByRole('main').getByRole('link', { name: 'Account', exact: true }).click();
	await expect(page).toHaveURL(/\/account$/);
});
