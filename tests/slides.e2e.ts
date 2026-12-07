import { expect, test, type Page } from '@playwright/test';
import { clickMove, moves, startLocalGame } from './app.ts';

test.use({ serviceWorkers: 'block' });

interface Slide {
	/** The sliding piece's top edge on each frame of its slide, in CSS pixels. */
	readonly tops: number[];
	/** Whether the browser ran the slide as an animation of the piece's `translate`. */
	animated: boolean;
	/** Writes to a sliding piece's inline style over its whole slide. */
	writes: number;
}

/** Watches, frame by frame from now on, the pieces that slide. */
async function watchSlides(page: Page) {
	await page.evaluate(() => {
		const slide: Slide = { tops: [], animated: false, writes: 0 };
		(window as unknown as { slide: Slide }).slide = slide;
		new MutationObserver((records) => {
			for (const r of records) if ((r.target as Element).matches('piece.anim')) slide.writes++;
		}).observe(document.querySelector('cg-board')!, {
			subtree: true,
			attributes: true,
			attributeFilter: ['style']
		});
		const tick = () => {
			const piece = document.querySelector('cg-board piece.anim');
			if (piece) {
				slide.tops.push(piece.getBoundingClientRect().top);
				slide.animated ||= piece
					.getAnimations()
					.some((a) =>
						(a.effect as KeyframeEffect).getKeyframes().some((frame) => 'translate' in frame)
					);
			}
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	return () => page.evaluate(() => (window as unknown as { slide: Slide }).slide);
}

const squareTop = (page: Page, rank: number) =>
	page.locator('cg-board').evaluate((board, rank) => {
		const { top, height } = board.getBoundingClientRect();
		return top + ((8 - rank) * height) / 8;
	}, rank);

test('a moved piece slides to its square as an animation the browser runs', async ({ page }) => {
	await startLocalGame(page);
	const slide = await watchSlides(page);
	await clickMove(page, 'e2e4');
	await expect(moves(page)).toHaveCount(1);
	await expect(page.locator('cg-board piece.anim')).toHaveCount(0);
	const { tops, animated, writes } = await slide();
	const from = await squareTop(page, 2);
	const to = await squareTop(page, 4);
	expect(animated).toBe(true);
	// It passes between the two squares on its way, always moving towards the second.
	expect(tops.some((top) => top < from - 2 && top > to + 2)).toBe(true);
	for (let i = 1; i < tops.length; i++) expect(tops[i]!).toBeLessThanOrEqual(tops[i - 1]! + 0.5);
	// chessground places the piece once and tidies it once; no script moves it frame by frame.
	expect(writes).toBeLessThanOrEqual(2);
	const landed = await page
		.locator('cg-board piece.pawn.white')
		.evaluateAll(
			(pieces) =>
				pieces
					.find((p) => (p as HTMLElement & { cgKey: string }).cgKey === 'e4')!
					.getBoundingClientRect().top
		);
	expect(Math.abs(landed - to)).toBeLessThan(1);
});

test('under reduced motion a moved piece goes straight to its square', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await startLocalGame(page);
	const slide = await watchSlides(page);
	await clickMove(page, 'e2e4');
	await expect(moves(page)).toHaveCount(1);
	const { tops, animated } = await slide();
	expect(animated).toBe(false);
	expect(tops).toEqual([]);
});
