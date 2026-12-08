import { expect, test, type Page } from '@playwright/test';
import {
	dealt,
	drag,
	importGame,
	loadPosition,
	open,
	openReview,
	openSolver,
	puzzleStage,
	settled,
	startBotGame,
	storeAnalysis,
	wrongMove
} from './app.ts';

/**
 * On a phone a review, a puzzle and the analysis board speak over the board, as a game does: the
 * coach's face and a bubble that fits its note, centred on the face, or the engine's lines. Nothing
 * docks over the board or opens over it, so no square is ever covered and there is no control to
 * expand what is said: a note longer than the area scrolls inside its bubble, with a thumb that
 * shows there is more, and no word is cut off or faded out. Every block but the board keeps to one side gutter, and the
 * page never scrolls. Measured on the installed app of an iPhone 16 Pro and on a small phone in a
 * browser.
 */

/** Every board screen draws the board a game does, so the analysis board's floor is the game's. */
const FLOORS = [
	{ viewport: { width: 375, height: 667 }, insets: false, floor: 322 },
	{ viewport: { width: 375, height: 667 }, insets: true, floor: 239 },
	{ viewport: { width: 390, height: 844 }, insets: false, floor: 388 },
	{ viewport: { width: 390, height: 844 }, insets: true, floor: 388 }
];

/** An iPhone's status bar over the screen and its home indicator under it. */
const INSETS =
	':root:root { --safe-top: 47px !important; --safe-bottom: 34px !important; --status-bar: 47px !important; }';
/** The installed app on an iPhone 16 Pro, under an opaque status bar. */
const INSTALLED =
	':root:root { --safe-top: 0px !important; --safe-bottom: 34px !important; --status-bar: 11px !important; }';

const PHONES = [
	{ viewport: { width: 402, height: 812 }, css: INSTALLED },
	{ viewport: { width: 375, height: 667 }, css: null }
];

/** Adds `css` to every page the test opens. */
const style = (page: Page, css: string) =>
	page.addInitScript((css) => {
		const add = () => {
			const el = document.createElement('style');
			el.textContent = css;
			document.head.append(el);
		};
		if (document.head) add();
		else document.addEventListener('DOMContentLoaded', add);
	}, css);

/**
 * What is wrong with the board screen as it stands: a square of the board under something else,
 * a control that expands or docks what is said, a block off the gutter, a page that scrolls.
 */
function layoutProblems(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const problems: string[] = [];
		const screen = document.querySelector('[data-board-screen]')!;
		const board = screen.querySelector('[data-region="board"]')!;
		const b = board.getBoundingClientRect();
		const size = b.width / 8;
		for (let file = 0; file < 8; file++)
			for (let rank = 0; rank < 8; rank++)
				for (const [dx, dy] of [
					[0.5, 0.5],
					[0.08, 0.08],
					[0.92, 0.08],
					[0.08, 0.92],
					[0.92, 0.92]
				]) {
					const hit = document.elementFromPoint(
						b.left + (file + dx!) * size,
						b.top + (rank + dy!) * size
					);
					if (!hit || !board.contains(hit)) {
						problems.push(`square ${file},${rank} under ${hit?.className || hit?.tagName}`);
						break;
					}
				}

		const visible = (el: Element) => {
			const r = el.getBoundingClientRect();
			return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
		};
		for (const el of document.querySelectorAll('[aria-expanded]'))
			if (visible(el)) problems.push(`expands: ${el.getAttribute('aria-label') ?? el.textContent}`);
		for (const el of screen.querySelectorAll('button, [role="button"]')) {
			const name = el.getAttribute('aria-label') ?? el.textContent ?? '';
			if (visible(el) && /read more|show less|expand|collapse/i.test(name))
				problems.push(`expands: ${name}`);
		}

		// What a block draws: its children, and theirs where a child lays out as its own children.
		const drawn = (el: Element): Element[] =>
			[...el.children].flatMap((child) =>
				getComputedStyle(child).display === 'contents' ? drawn(child) : [child]
			);
		const blocks = [...screen.querySelectorAll('[data-gutter]')].map((region) => {
			const boxes = drawn(region)
				.map((child) => child.getBoundingClientRect())
				.filter((box) => box.width > 0);
			return {
				region: region.getAttribute('data-region'),
				left: Math.min(...boxes.map((box) => box.left)),
				right: Math.max(...boxes.map((box) => box.right))
			};
		});
		const gutter = blocks[0]?.left ?? 0;
		if (gutter < 12) problems.push(`a gutter of ${gutter}`);
		for (const block of blocks) {
			if (Math.abs(block.left - gutter) > 0.5)
				problems.push(`${block.region} starts at ${block.left}, not ${gutter}`);
			if (Math.abs(innerWidth - block.right - gutter) > 0.5)
				problems.push(`${block.region} ends at ${block.right}, not ${innerWidth - gutter}`);
		}

		const page = document.documentElement;
		if (page.scrollHeight > innerHeight) problems.push(`page scrolls: ${page.scrollHeight}`);
		if (page.scrollWidth > innerWidth) problems.push(`page overflows: ${page.scrollWidth}`);
		return problems;
	});
}

/**
 * What is wrong with the coach's bubble over the board: words faded out or cut off, a note longer
 * than the bubble with no way to scroll it or no thumb to say so, a bubble out of its area.
 */
function bubbleProblems(page: Page): Promise<string[]> {
	return page.evaluate(async () => {
		const problems: string[] = [];
		const area = document.querySelector('[data-region="speech"]')!;
		const bubble = area.querySelector('.coach.board .bubble');
		const scroller = area.querySelector<HTMLElement>('.coach.board .scroller');
		if (!bubble || !scroller) return ['no bubble over the board'];
		for (let el: Element | null = scroller; el && el !== area; el = el.parentElement) {
			const mask = getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage;
			if (mask && mask !== 'none') problems.push(`faded out by ${el.className}`);
		}
		const outer = area.getBoundingClientRect();
		const box = bubble.getBoundingClientRect();
		if (box.top < outer.top - 0.5 || box.bottom > outer.bottom + 0.5)
			problems.push('the bubble out of its area');
		if (box.bottom > innerHeight) problems.push('the bubble off the screen');
		if (scroller.scrollWidth > scroller.clientWidth + 0.5)
			problems.push('words run past its width');
		const face = area.querySelector('.coach.board > :first-child')!.getBoundingClientRect();
		if (Math.abs(box.top + box.height / 2 - (face.top + face.height / 2)) > 1)
			problems.push('the bubble off the face’s middle');
		if (scroller.scrollHeight <= scroller.clientHeight + 1) {
			// A note it holds whole, the bubble fits to it, with no empty band under the words.
			const words = scroller.querySelector('.swap')!.getBoundingClientRect();
			const room = parseFloat(getComputedStyle(scroller).paddingBottom);
			if (scroller.getBoundingClientRect().bottom - words.bottom > room + 1)
				problems.push('room left empty under the note');
		} else {
			if (getComputedStyle(scroller).overflowY !== 'auto') problems.push('longer, and no scroll');
			if (!bubble.querySelector('.thumb')) problems.push('longer, and no thumb');
			// The last line shows whole once scrolled to the end.
			scroller.scrollTop = scroller.scrollHeight;
			await new Promise((done) => requestAnimationFrame(done));
			const words = [...scroller.querySelectorAll('.headline, .body')].at(-1)!;
			if (words.getBoundingClientRect().bottom > scroller.getBoundingClientRect().bottom + 0.5)
				problems.push('the last line out of reach');
			scroller.scrollTop = 0;
		}
		return problems;
	});
}

/** Waits for a note to settle in over the last. */
const said = async (page: Page) => {
	await settled(page);
	await page.waitForTimeout(500);
};

for (const phone of PHONES)
	test.describe(`at ${phone.viewport.width}×${phone.viewport.height}${phone.css ? ', installed' : ''}`, () => {
		test.skip(({ isMobile }) => !isMobile, 'a phone');
		test.use({ viewport: phone.viewport, serviceWorkers: 'block' });
		test.beforeEach(async ({ page }) => {
			if (phone.css) await style(page, phone.css);
		});

		test('every note of a review speaks over the board, whole or scrolled, with nothing covered', async ({
			page
		}) => {
			test.setTimeout(180_000);
			await importGame(page);
			await storeAnalysis(page);
			await openReview(page, undefined, 'moves');
			await expect(page.locator('.coach.board')).toBeVisible();
			await page.keyboard.press('Home');
			const next = page.getByRole('button', { name: 'Next move' });
			const problems: string[] = [];
			let longer = 0;
			for (let ply = 0; ; ply++) {
				await said(page);
				for (const problem of [...(await layoutProblems(page)), ...(await bubbleProblems(page))])
					problems.push(`ply ${ply}: ${problem}`);
				if (await page.locator('.coach.board .thumb').isVisible()) longer++;
				if (await next.isDisabled()) break;
				await next.click();
			}
			expect(problems).toEqual([]);
			// The game has notes longer than a small phone's bubble, which scroll.
			if (phone.viewport.height < 700) expect(longer).toBeGreaterThan(0);

			// A retry, its verdict and the best move keep the same layout.
			const retry = page.getByRole('button', { name: 'Retry' });
			await page.keyboard.press('Home');
			for (let i = 0; i < 12 && !(await retry.isVisible()); i++) {
				await page.getByRole('button', { name: 'Next mistake' }).click();
				await said(page);
			}
			await retry.click();
			await said(page);
			expect(await layoutProblems(page)).toEqual([]);
			await page.getByRole('button', { name: 'Cancel' }).click();
			await page.getByRole('button', { name: 'Best', exact: true }).click();
			await said(page);
			expect([...(await layoutProblems(page)), ...(await bubbleProblems(page))]).toEqual([]);
		});

		test('a puzzle speaks over the board, while solving, after a miss and once solved', async ({
			page
		}) => {
			await openSolver(page);
			const puzzle = await dealt(page);
			await said(page);
			expect([...(await layoutProblems(page)), ...(await bubbleProblems(page))]).toEqual([]);
			await drag(page, wrongMove(puzzle.fen, puzzle.moves));
			await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
			await said(page);
			expect([...(await layoutProblems(page)), ...(await bubbleProblems(page))]).toEqual([]);
			await page.getByRole('button', { name: 'Retry' }).click();
			await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true');
			for (let i = 1; i < puzzle.moves.length; i += 2) {
				await drag(page, puzzle.moves[i]!);
				if (i + 2 >= puzzle.moves.length) break;
				await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'false');
				await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true');
			}
			await expect(page.getByRole('button', { name: 'Next puzzle' })).toBeVisible();
			await said(page);
			expect([...(await layoutProblems(page)), ...(await bubbleProblems(page))]).toEqual([]);
		});

		test('the analysis board has its engine lines over the board, with nothing covered', async ({
			page
		}) => {
			await open(page, 'analysis');
			await loadPosition(
				page,
				'1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7'
			);
			await page.keyboard.press('End');
			await expect(page.getByText(/^Depth \d+$/)).toBeVisible({ timeout: 30_000 });
			await said(page);
			expect(await layoutProblems(page)).toEqual([]);
			// Each line keeps to its row, and the lines to the area over the board.
			const area = (await page.locator('[data-region="speech"]').boundingBox())!;
			const lines = (await page.getByRole('list', { name: 'Engine lines' }).boundingBox())!;
			expect(lines.y).toBeGreaterThanOrEqual(area.y - 0.5);
			expect(lines.y + lines.height).toBeLessThanOrEqual(area.y + area.height + 0.5);
		});
	});

test.use({ serviceWorkers: 'block' });

for (const phone of FLOORS)
	test(`on a ${phone.viewport.width}×${phone.viewport.height} phone${phone.insets ? ' with an iPhone’s insets' : ''}, the board is as large as a game’s`, async ({
		page,
		isMobile
	}) => {
		test.skip(!isMobile, 'a phone');
		await page.setViewportSize(phone.viewport);
		if (phone.insets) await style(page, INSETS);
		await open(page, 'analysis');
		await expect(page.locator('cg-board')).toBeVisible();
		await page.waitForTimeout(500);
		const width = async () => (await page.locator('cg-board').boundingBox())!.width;
		expect(await width()).toBeGreaterThanOrEqual(phone.floor);
		await startBotGame(page, 'Pip', { preset: 'Friendly' });
		await page.waitForTimeout(500);
		expect(await width()).toBeGreaterThanOrEqual(phone.floor);
	});
