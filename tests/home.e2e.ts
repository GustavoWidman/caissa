import { expect, test, type Page } from '@playwright/test';
import { importGame, open, settled } from './app.ts';

test.use({ serviceWorkers: 'block' });

/** Imports an export file of games and puzzles through the Data screen. */
async function load(page: Page, file: string, games: number) {
	await open(page, 'data');
	await page.locator('input[type=file]').setInputFiles(file);
	await expect(page.getByText(new RegExp(`^Imported ${games} games`))).toBeVisible();
}

/** Home's states: a first run, one game, a few with a game open, and months of history. */
const STATES: Record<string, (page: Page) => Promise<void>> = {
	'a first run': async () => {},
	'one game': (page) => importGame(page),
	'a few games': (page) => load(page, 'tests/fixtures/home-games.json', 10),
	'months of games and puzzles': (page) => load(page, 'tests/fixtures/home-history.json', 57)
};

/** The elements drawn outside the card that holds them, each named by its class and text. */
const spills = (page: Page) =>
	page.evaluate(() => {
		const out: string[] = [];
		for (const card of document.querySelectorAll('main .card')) {
			const box = card.getBoundingClientRect();
			if (!box.width) continue;
			for (const el of card.querySelectorAll('*')) {
				// A drawing's parts are clipped to the drawing.
				if (el instanceof SVGElement && el.ownerSVGElement) continue;
				const r = el.getBoundingClientRect();
				if (!r.width || !r.height) continue;
				if (
					r.left < box.left - 1 ||
					r.right > box.right + 1 ||
					r.top < box.top - 1 ||
					r.bottom > box.bottom + 1
				)
					out.push(`${el.getAttribute('class')} "${el.textContent?.trim().slice(0, 30)}"`);
			}
		}
		return out;
	});

for (const [state, setUp] of Object.entries(STATES))
	test(`with ${state}, every card on Home holds its whole content`, async ({ page, isMobile }) => {
		await setUp(page);
		const sizes = isMobile
			? [
					[402, 812],
					[375, 667]
				]
			: [
					[1440, 900],
					[1024, 768]
				];
		for (const [width, height] of sizes) {
			await page.setViewportSize({ width: width!, height: height! });
			await open(page, 'home');
			await expect(page.getByRole('heading', { name: 'Recent games' })).toBeVisible();
			await settled(page);
			expect(await spills(page), `at ${width}x${height}`).toEqual([]);
		}
	});

test('a phone shows two recent games on Home without scrolling, above the docked Play', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'a phone docks Play over the tab bar');
	// The installed app on an iPhone 16 Pro, with the home indicator under the tab bar.
	await page.setViewportSize({ width: 402, height: 812 });
	await page.addInitScript(() => {
		document.addEventListener('DOMContentLoaded', () => {
			const style = document.createElement('style');
			style.textContent = ':root:root { --safe-bottom: 34px !important; }';
			document.head.append(style);
		});
	});
	await load(page, 'tests/fixtures/home-history.json', 57);
	await open(page, 'home');
	const main = page.getByRole('main');
	const play = main.getByRole('link', { name: 'Play', exact: true }).filter({ visible: true });
	const rows = main.getByRole('article');
	await expect(rows.first()).toBeVisible();
	await settled(page);
	const top = (await play.boundingBox())!.y;
	const boxes = await rows.evaluateAll((all) => all.map((r) => r.getBoundingClientRect().toJSON()));
	const seen = boxes.filter((b) => b.top >= 0 && b.bottom <= top);
	expect(seen.length, 'recent games in view above Play').toBeGreaterThanOrEqual(2);
});
