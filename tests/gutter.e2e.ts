import { expect, test, type Page } from '@playwright/test';
import { open, openGame, openReview, settled, type Screen } from './app.ts';

/**
 * One side gutter on a phone, the same on every screen: whatever is drawn either runs from edge
 * to edge or keeps 16 px clear of both sides, something stands right on that line, every
 * heading over the content starts on it, and nothing is cut off at a side. Checked with months of games and puzzles, as a player's
 * own phone holds them, at the installed app's size and the smallest phone's.
 */
const GUTTER = 16;

test.use({ serviceWorkers: 'block' });

/** An iPhone's insets on its home screen: a status band over the page, the home indicator under it. */
const INSETS =
	':root:root { --safe-top: 0px !important; --safe-bottom: 34px !important; --status-bar: 11px !important; }';

const PHONES = [
	{ width: 402, height: 812, insets: true },
	{ width: 375, height: 667, insets: false }
] as const;

/** Every screen but those built round a board, which a game stands for below. */
const SCREENS: readonly Screen[] = [
	'home',
	'games',
	'puzzles',
	'more',
	'appearance',
	'gameplay',
	'assists',
	'profile',
	'data',
	'about',
	'account',
	'link',
	'code',
	'friend',
	'play'
];

async function asPhone(page: Page, phone: (typeof PHONES)[number]) {
	await page.setViewportSize({ width: phone.width, height: phone.height });
	if (phone.insets)
		await page.addInitScript((css) => {
			const add = () => {
				const style = document.createElement('style');
				style.textContent = css;
				document.head.append(style);
			};
			if (document.head) add();
			else document.addEventListener('DOMContentLoaded', add);
		}, INSETS);
	await open(page, 'data');
	await page.locator('input[type=file]').setInputFiles('tests/fixtures/home-history.json');
	await expect(page.getByText(/^Imported 57 games/)).toBeVisible();
}

/** Waits for the screen to stand still: in place, and every entrance played out. */
async function still(page: Page) {
	await settled(page);
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					document
						.getAnimations()
						.filter(
							(a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity
						).length
			)
		)
		.toBe(0);
}

/**
 * What breaks the gutter on the screen: each box drawn between an edge and the gutter, each
 * heading off the gutter, and whether anything stands on it at all.
 */
const breaks = (page: Page) =>
	page.evaluate((gutter) => {
		const width = document.documentElement.clientWidth;
		const name = (el: Element) =>
			`${el.tagName.toLowerCase()}.${[...el.classList].filter((c) => !c.startsWith('svelte-')).join('.')} "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
		const shown = (el: Element) => {
			const box = el.getBoundingClientRect();
			const style = getComputedStyle(el);
			return box.width > 1 && box.height > 1 && style.visibility !== 'hidden';
		};
		/** Text, a picture, a control, or a box with a fill, a shadow or a border of its own. */
		const drawn = (el: Element) => {
			if ([...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()))
				return true;
			if (/^(img|svg|input|button|a|canvas|select|textarea)$/i.test(el.tagName)) return true;
			const style = getComputedStyle(el);
			return (
				style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
				style.backgroundImage !== 'none' ||
				style.boxShadow !== 'none' ||
				parseFloat(style.borderLeftWidth) > 0 ||
				parseFloat(style.borderTopWidth) > 0
			);
		};
		/** A row that scrolls sideways runs its content under the gutter on purpose. */
		const scrolled = (el: Element) => {
			for (let p = el.parentElement; p; p = p.parentElement) {
				const x = getComputedStyle(p).overflowX;
				if ((x === 'auto' || x === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true;
			}
			return false;
		};
		const outside = (el: Element) =>
			!!el.closest('.navbar, [data-region="board"], dialog:not([open]), .visually-hidden') ||
			(el instanceof SVGElement && !!el.ownerSVGElement);

		const main = document.querySelector('main')!;
		const off: string[] = [];
		let onGutter = false;
		const reported = new Set<Element>();
		for (const el of main.querySelectorAll('*')) {
			if (outside(el) || !shown(el) || !drawn(el) || scrolled(el)) continue;
			const box = el.getBoundingClientRect();
			if (Math.abs(box.left - gutter) < 0.5 || Math.abs(width - box.right - gutter) < 0.5)
				onGutter = true;
			const bleeds = box.left < 0.5 && box.right > width - 0.5;
			if (bleeds || (box.left > gutter - 0.5 && box.right < width - gutter + 0.5)) continue;
			reported.add(el);
			let inside = false;
			for (let p = el.parentElement; p; p = p.parentElement) if (reported.has(p)) inside = true;
			if (!inside)
				off.push(`${name(el)} at ${Math.round(box.left)}..${Math.round(width - box.right)}`);
		}

		/** A heading inside a card lines up with the card's content instead. */
		const carded = (el: Element) => {
			for (let p = el.parentElement; p && p !== main; p = p.parentElement)
				if (drawn(p) && p.getBoundingClientRect().width < width) return true;
			return false;
		};
		const headings: string[] = [];
		for (const h of main.querySelectorAll('h1, h2, h3')) {
			if (outside(h) || !shown(h) || carded(h)) continue;
			const text = document.createRange();
			text.selectNodeContents(h);
			const left = text.getBoundingClientRect().left;
			if (Math.abs(left - gutter) > 0.5) headings.push(`${name(h)} at ${Math.round(left)}`);
		}
		/** A box that hides part of what it holds sideways, other than text it ends with an ellipsis. */
		const cut: string[] = [];
		for (const el of main.querySelectorAll('*')) {
			if (outside(el) || !shown(el)) continue;
			const style = getComputedStyle(el);
			if (style.overflowX !== 'hidden' && style.overflowX !== 'clip') continue;
			if (style.textOverflow === 'ellipsis' || el.scrollWidth <= el.clientWidth + 1) continue;
			cut.push(`${name(el)} ${el.scrollWidth} in ${el.clientWidth}`);
		}
		return { off, headings, onGutter, cut };
	}, GUTTER);

for (const phone of PHONES)
	test.describe(`at ${phone.width}×${phone.height}`, () => {
		test.skip(({ isMobile }) => !isMobile, 'a phone’s layout');

		test('every screen keeps one side gutter, its headings on it', async ({ page }) => {
			test.setTimeout(180_000);
			await asPhone(page, phone);
			for (const screen of SCREENS) {
				await open(page, screen);
				await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
				await still(page);
				// Content that loads after the screen, as Account's does, stands on the gutter once in.
				await expect
					.poll(async () => (await breaks(page)).onGutter, `${screen}: something on the gutter`)
					.toBe(true);
				await still(page);
				const found = await breaks(page);
				expect(found.off, `${screen}: boxes between an edge and the gutter`).toEqual([]);
				expect(found.headings, `${screen}: headings off the gutter`).toEqual([]);
				expect(found.cut, `${screen}: content cut at a side`).toEqual([]);
			}
			await openGame(page, 'e2e-history-open');
			await expect(page.locator('cg-board')).toBeVisible();
			await still(page);
			const game = await breaks(page);
			expect(game.off, 'a game: boxes between an edge and the gutter').toEqual([]);
			expect(game.onGutter).toBe(true);
		});

		test.fixme('a review, a puzzle and the analysis board keep the same gutter', async ({
			page
		}) => {
			await asPhone(page, phone);
			for (const go of [
				() => openReview(page, 'e2e-history-00'),
				() => openReview(page, 'e2e-history-00', 'moves'),
				() => open(page, 'solve'),
				() => open(page, 'analysis')
			]) {
				await go();
				await expect(page.getByRole('main')).toBeVisible();
				await still(page);
				expect((await breaks(page)).off).toEqual([]);
			}
		});
	});
