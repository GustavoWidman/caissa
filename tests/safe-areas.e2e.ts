import { expect, test, type Page } from '@playwright/test';
import { botTile, importGame, open, settled, type Screen } from './app.ts';

/**
 * An iPhone app on the home screen draws under the status bar and the home indicator. A browser
 * here reports no safe areas, so the test sets the app's own tokens to an iPhone's.
 */
const IPHONE = ':root:root { --safe-top: 47px !important; --safe-bottom: 34px !important; }';
const TOP = 47;

test.describe('on an iPhone home screen', () => {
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
		}, IPHONE);
	});

	/**
	 * Scrolls what scrolls under the middle of the screen (the nearest scrolling ancestor of the
	 * element there, or the page) to its middle, or back up a little, and says whether it moved.
	 */
	function scroll(page: Page, to: 'middle' | 'up'): Promise<boolean> {
		return page.evaluate((to) => {
			let at = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
			while (at && at !== document.documentElement) {
				const { overflowY } = getComputedStyle(at);
				if (/(auto|scroll)/.test(overflowY) && at.scrollHeight > at.clientHeight + 1) break;
				at = at.parentElement;
			}
			const scroller = at && at !== document.documentElement ? at : document.scrollingElement!;
			const before = scroller.scrollTop;
			const middle = (scroller.scrollHeight - scroller.clientHeight) / 2;
			scroller.scrollTop = to === 'middle' ? middle : before - 160;
			return scroller.scrollTop !== before;
		}, to);
	}

	/**
	 * Where the controls pinned to the foot of the screen end, or null when none is: content may
	 * scroll to the screen's edge, as on iOS, but never show between a docked control and it.
	 */
	function dockEnd(page: Page): Promise<number | null> {
		return page.evaluate(() => {
			const ends = [...document.querySelectorAll('body *')].flatMap((element) => {
				const { position } = getComputedStyle(element);
				if (position !== 'fixed' && position !== 'sticky') return [];
				const box = element.getBoundingClientRect();
				const nearFoot =
					box.height > 0 && box.top > innerHeight / 2 && box.bottom > innerHeight - 160;
				return nearFoot ? [box.bottom] : [];
			});
			return ends.length ? Math.max(...ends) : null;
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
	 * Content scrolling on `screen` never shows under the status bar, nor below a control docked
	 * at the foot. Returns whether the screen had anything to scroll.
	 */
	async function holdsItsEdges(page: Page, screen: string): Promise<boolean> {
		await settled(page);
		await page.waitForLoadState('networkidle');
		await page.waitForTimeout(300);
		if (!(await scroll(page, 'middle'))) return false;
		await page.waitForTimeout(400);
		const dock = await dockEnd(page);
		const before = await strips(page, dock);
		await scroll(page, 'up');
		await page.waitForTimeout(400);
		const after = await strips(page, dock);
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

	test('no screen scrolls its content under the status bar or below its docked controls', async ({
		page
	}) => {
		test.setTimeout(180_000);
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

		// The screens taller than a phone were scrolled, so the check looked at moving content.
		expect(scrolled).toEqual(expect.arrayContaining(['puzzles', 'profile', 'play']));
	});
});
