import { expect, test } from '@playwright/test';
import { importGame, REVIEW_GAME_ID, SCREENS } from './app.ts';

/**
 * iOS blurs the top of a home screen app unless the status bar is opaque and WebKit finds a
 * container at the top edge (LocalFrameView::fixedContainerEdges). From the element 4px below the middle of the edge it
 * walks up to the first fixed or sticky box at least 90% of the viewport wide and at most 5%
 * taller than it, takes the first plain background colour on a box over 10px along the way,
 * and treats the edge as glass if any box on the way has a backdrop filter.
 */
function topEdge() {
	const width = innerWidth;
	const height = innerHeight;
	let color: string | null = null;
	for (
		let el: Element | null = document.elementFromPoint(width / 2, 4);
		el;
		el = el.parentElement
	) {
		const style = getComputedStyle(el);
		const box = el.getBoundingClientRect();
		const filter = style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter');
		if (filter && filter !== 'none') return { container: null, color, glass: true };
		const opaque = !/rgba\(.*,\s*0(\.\d+)?\)$|transparent/.test(style.backgroundColor);
		if (color === null && opaque && box.width > 10 && box.height > 10)
			color = style.backgroundColor;
		const pinned = style.position === 'fixed' || style.position === 'sticky';
		if (pinned && box.width >= 0.9 * width && box.height <= 1.05 * height)
			return { container: el.className, color, glass: false };
	}
	return { container: null, color, glass: false };
}

test.describe('the top edge on a phone', () => {
	test.skip(({ isMobile }) => !isMobile, 'the status bar band is for phones');
	test.use({ serviceWorkers: 'block' });

	test.beforeEach(async ({ page, context }) => {
		// iPhone insets under an opaque status bar, and the standalone rules switched on as in an
		// installed app.
		await context.addInitScript(() => {
			document.addEventListener('DOMContentLoaded', () => {
				const style = document.createElement('style');
				style.textContent = ':root { --safe-top: 0px !important; --safe-bottom: 34px !important; }';
				document.head.append(style);
			});
		});
		await context.route('**/*.css', async (route) => {
			const response = await route.fetch();
			const body = (await response.text()).replace(/\(display-mode: *standalone\)/g, 'all');
			await route.fulfill({ response, body });
		});
		await importGame(page);
	});

	test('keeps the status bar opaque', async ({ page }) => {
		await expect(
			page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')
		).toHaveAttribute('content', 'default');
	});

	const paths = [
		...(
			['home', 'play', 'puzzles', 'solve', 'analysis', 'games', 'more', 'appearance'] as const
		).map((screen) => SCREENS[screen]),
		`/play/${REVIEW_GAME_ID}`,
		`/review/${REVIEW_GAME_ID}`
	];

	test('tints the status bar one colour on every screen, tab or pushed', async ({ page }) => {
		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme });
			const colours = new Map<string, string>();
			for (const path of paths) {
				await page.goto(path);
				await expect(page.locator('main').first()).not.toBeEmpty();
				colours.set(path, (await page.evaluate(topEdge)).color!);
			}
			const seen = [...new Set(colours.values())];
			expect(seen, JSON.stringify(Object.fromEntries(colours))).toHaveLength(1);
		}
	});

	for (const path of paths) {
		test(`${path} gives WebKit a solid fixed container`, async ({ page }) => {
			await page.goto(path);
			await expect(page.locator('main').first()).not.toBeEmpty();
			for (const scroll of [0, 300]) {
				await page.evaluate((y) => window.scrollTo(0, y), scroll);
				const edge = await page.evaluate(topEdge);
				expect(edge.glass).toBe(false);
				expect(edge.container).not.toBeNull();
				expect(edge.color).toMatch(/^rgb\(/);
			}
		});
	}
});
