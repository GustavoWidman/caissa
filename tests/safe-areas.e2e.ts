import { expect, test, type Page } from '@playwright/test';
import { botTile, importGame, open, settled, type Screen } from './app.ts';

/**
 * An iPhone app on the home screen draws under the home indicator, and under a translucent
 * status bar, or below an opaque one, which leaves the page a band of its own at the top to tint
 * the bar with. A browser here reports no safe areas and is no home screen app, so the test sets
 * the app's own tokens to an iPhone's, and gives the page the height the phone does.
 */
interface Model {
	readonly name: string;
	readonly css: string;
	/** The status bar's strip at the top of the page. */
	readonly top: number;
	readonly homeIndicator: number;
	readonly viewports: readonly { width: number; height: number }[];
}

const MODELS: readonly Model[] = [
	{
		name: 'under a translucent status bar',
		css: ':root:root { --safe-top: 47px !important; --safe-bottom: 34px !important; }',
		top: 47,
		homeIndicator: 34,
		viewports: [
			{ width: 390, height: 844 },
			{ width: 375, height: 667 }
		]
	},
	{
		name: 'below an opaque status bar',
		css: ':root:root { --safe-top: 0px !important; --safe-bottom: 34px !important; --status-bar: 11px !important; }',
		top: 11,
		homeIndicator: 34,
		viewports: [
			{ width: 393, height: 793 },
			{ width: 390, height: 797 }
		]
	},
	{
		name: 'below an opaque status bar, with a home button',
		css: ':root:root { --safe-top: 0px !important; --safe-bottom: 0px !important; --status-bar: 11px !important; }',
		top: 11,
		homeIndicator: 0,
		viewports: [{ width: 375, height: 647 }]
	}
];

/** Where the scrolling content stands: at its top, its middle, just short of its end, its end. */
type Position = 'top' | 'middle' | 'near end' | 'end';
const POSITIONS: readonly Position[] = ['top', 'middle', 'near end', 'end'];

for (const { name, css, top: TOP, homeIndicator: HOME_INDICATOR, viewports } of MODELS)
	test.describe(`on an iPhone home screen, ${name}`, () => {
		test.skip(({ isMobile }) => !isMobile, 'safe areas are a phone’s');
		test.use({ serviceWorkers: 'block' });

		test.beforeEach(async ({ page }) => {
			await page.addInitScript((css) => {
				const add = () => {
					const style = document.createElement('style');
					style.textContent = css;
					document.head.append(style);
				};
				if (document.head) add();
				else document.addEventListener('DOMContentLoaded', add);
			}, css);
		});

		/**
		 * Scrolls what scrolls under the middle of the screen (the nearest scrolling ancestor of the
		 * element there, or the page) to a position, or back up a little, and says whether it moved.
		 */
		async function scroll(page: Page, to: Position | 'up'): Promise<boolean> {
			const moved = await page.evaluate((to) => {
				let at = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
				while (at && at !== document.documentElement) {
					const { overflowY } = getComputedStyle(at);
					if (/(auto|scroll)/.test(overflowY) && at.scrollHeight > at.clientHeight + 1) break;
					at = at.parentElement;
				}
				const scroller = at && at !== document.documentElement ? at : document.scrollingElement!;
				const before = scroller.scrollTop;
				const end = scroller.scrollHeight - scroller.clientHeight;
				scroller.scrollTop = {
					top: 0,
					middle: end / 2,
					'near end': end - 16,
					end,
					up: before - 160
				}[to];
				return scroller.scrollTop !== before;
			}, to);
			// Sticky boxes, and anything else that follows the scroll, settle within a frame or two.
			await page.evaluate(
				() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
			);
			return moved;
		}

		/**
		 * The boxes pinned at the foot of the screen, fixed or sticky, as docked controls and the tab
		 * bar are: where the highest begins and the lowest ends, or null when none is.
		 */
		function docked(page: Page): Promise<{ top: number; bottom: number } | null> {
			return page.evaluate(() => {
				const boxes = [...document.querySelectorAll('body *')].flatMap((element) => {
					const { position } = getComputedStyle(element);
					if (position !== 'fixed' && position !== 'sticky') return [];
					const box = element.getBoundingClientRect();
					const nearFoot =
						box.height > 0 && box.top > innerHeight / 2 && box.bottom > innerHeight - 160;
					return nearFoot ? [box] : [];
				});
				if (!boxes.length) return null;
				return {
					top: Math.min(...boxes.map((box) => box.top)),
					bottom: Math.max(...boxes.map((box) => box.bottom))
				};
			});
		}

		/**
		 * Where the screen's content ends: the lowest box of the main area that scrolls with the page
		 * and paints something, as text, a control, an image, a fill or a border.
		 */
		function contentEnd(page: Page): Promise<number> {
			return page.evaluate(() => {
				const main = document.querySelector('main')!;
				const pinned = (element: Element) => {
					for (let at: Element | null = element; at && at !== main; at = at.parentElement) {
						const { position } = getComputedStyle(at);
						if (position === 'fixed' || position === 'sticky' || at.tagName === 'DIALOG')
							return true;
					}
					return false;
				};
				const paints = (element: Element) => {
					const style = getComputedStyle(element);
					if (style.visibility === 'hidden') return false;
					if (/^(BUTTON|INPUT|TEXTAREA|SELECT|IMG|SVG|CANVAS)$/.test(element.tagName.toUpperCase()))
						return true;
					const text = [...element.childNodes].some(
						(node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()
					);
					const fill = !/^(transparent|rgba\(.*,\s*0\))$/.test(style.backgroundColor);
					return text || fill || parseFloat(style.borderBottomWidth) > 0;
				};
				let end = 0;
				for (const element of main.querySelectorAll('*')) {
					const box = element.getBoundingClientRect();
					if (box.width <= 1 || box.height <= 1 || box.bottom <= end) continue;
					if (paints(element) && !pinned(element)) end = box.bottom;
				}
				return end;
			});
		}

		/** The status bar's strip, and the strip under the docked controls, as pixels. */
		async function strips(page: Page, dock: number | null): Promise<[Buffer, Buffer | null]> {
			const { width, height } = page.viewportSize()!;
			const shot = (y: number, h: number) =>
				page.screenshot({ clip: { x: 0, y, width, height: h }, animations: 'disabled' });
			const below = dock === null ? 0 : Math.floor(height - dock);
			return [await shot(0, TOP), below > 0 ? await shot(height - below, below) : null];
		}

		/**
		 * On `screen`, a docked control stays on the foot wherever scrolling content stands, the content's
		 * last item ends clear of the home indicator and of what is docked, and scrolling content never
		 * shows under the status bar nor below a docked control. Returns whether the screen had
		 * anything to scroll.
		 */
		async function holdsItsEdges(page: Page, screen: string): Promise<boolean> {
			await settled(page);
			await page.waitForLoadState('networkidle');
			await page.waitForTimeout(300);
			const { height } = page.viewportSize()!;

			// Content that fits the screen ends on its controls; content that scrolls leaves them on
			// the foot, the whole way to its end, where the check below looks at its last item.
			const scrolls = await scroll(page, 'middle');
			for (const position of scrolls ? POSITIONS : []) {
				await scroll(page, position);
				const dock = await docked(page);
				expect
					.soft(
						dock?.bottom ?? height,
						`${screen}: the docked controls leave the foot at the ${position}`
					)
					.toBeCloseTo(height, 0);
			}

			const dock = await docked(page);
			const clear = Math.min(height - HOME_INDICATOR, dock?.top ?? height);
			expect
				.soft(
					await contentEnd(page),
					`${screen}: the last item ends under the home indicator or the docked controls`
				)
				.toBeLessThanOrEqual(clear);

			if (!scrolls) return false;
			await scroll(page, 'middle');
			await page.waitForTimeout(400);
			const foot = (await docked(page))?.bottom ?? null;
			const before = await strips(page, foot);
			await scroll(page, 'up');
			await page.waitForTimeout(400);
			const after = await strips(page, foot);
			expect
				.soft(after[0].equals(before[0]), `${screen}: content shows under the status bar`)
				.toBe(true);
			expect
				.soft(
					after[1] === null || after[1].equals(before[1]!),
					`${screen}: content shows below the docked controls`
				)
				.toBe(true);
			return true;
		}

		for (const viewport of viewports)
			test(`at ${viewport.width}x${viewport.height}, every screen keeps its content clear of the status bar, the home indicator and its docked controls`, async ({
				page
			}) => {
				test.setTimeout(240_000);
				await page.setViewportSize(viewport);
				await importGame(page);
				const screens: Screen[] = [
					'home',
					'puzzles',
					'games',
					'more',
					'profile',
					'appearance',
					'gameplay',
					'assists',
					'data',
					'about',
					'account',
					'link'
				];
				const scrolled: string[] = [];
				for (const screen of screens) {
					await open(page, screen);
					if (await holdsItsEdges(page, screen)) scrolled.push(screen);
				}

				// Play, with a bot picked so its card stands over the grid, and that bot's options.
				await open(page, 'play');
				await botTile(page, 'Linh').click();
				if (await holdsItsEdges(page, 'play')) scrolled.push('play');
				await page.getByRole('button', { name: 'Choose' }).click();
				await holdsItsEdges(page, 'a bot’s options');

				// A friend on this device, whose options end on Start.
				await open(page, 'play');
				await page.getByRole('button', { name: /^A friend on this device/ }).click();
				await holdsItsEdges(page, 'a friend’s options');

				// The screens taller than a phone were scrolled, so the check looked at moving content.
				expect(scrolled).toEqual(expect.arrayContaining(['puzzles', 'profile', 'play']));
			});
	});
