import { expect, test, type Page } from '@playwright/test';
import { botReplies, lift, moves, squareAt, startBotGame, swipe, type Point } from './app.ts';

/** Moving on the board with a finger. */
test.skip(({ isMobile }) => !isMobile, 'a finger on the board');
test.use({ serviceWorkers: 'block' });

/** The width of a square, in CSS pixels. */
async function squareSize(page: Page) {
	const [a1, b1] = [await squareAt(page, 'a1'), await squareAt(page, 'b1')];
	return Math.abs(b1.x - a1.x);
}

/** Where the dragged piece is drawn, as the player sees it. */
const drawnPiece = (page: Page) =>
	page.locator('piece.dragging').evaluate((piece) => {
		const box = piece.getBoundingClientRect();
		const art = getComputedStyle(piece, '::before');
		const px = (value: string, of: number) =>
			value.endsWith('%') ? (Number.parseFloat(value) * of) / 100 : Number.parseFloat(value);
		const left = box.left + px(art.left, box.width);
		const right = box.right - px(art.right, box.width);
		const top = box.top + px(art.top, box.height);
		const bottom = box.bottom - px(art.bottom, box.height);
		const shift = px(art.translate.split(' ')[1] ?? '0', bottom - top);
		return { top: top + shift, bottom: bottom + shift, width: right - left };
	});

test('a dragged piece rides above the finger, and the square under it is ringed', async ({
	page
}) => {
	await startBotGame(page);
	const size = await squareSize(page);
	const [e2, e4] = [await squareAt(page, 'e2'), await squareAt(page, 'e4')];
	await swipe(page, [e2, e4], { ms: 300, lift: false });

	const piece = await drawnPiece(page);
	expect(piece.bottom, 'the piece is clear of the fingertip').toBeLessThan(e4.y - size / 4);
	expect(piece.width, 'the piece grows under a finger').toBeGreaterThan(size * 1.4);
	const ring = await page
		.locator('square.move-dest.hover')
		.evaluate((square) => Number.parseFloat(getComputedStyle(square, '::after').width));
	expect(ring, 'the ring shows around a thumb').toBeGreaterThan(size * 1.9);

	await lift(page, e4);
	await expect(moves(page)).toHaveCount(1);
	await expect(moves(page).first()).toHaveText('e4');
});

/** A tap on `square` whose finger slides `by` before it lifts, from a point `from` its middle. */
async function wobblyTap(page: Page, square: string, from: Point, by: Point, lifted = true) {
	const middle = await squareAt(page, square);
	const at = { x: middle.x + from.x, y: middle.y + from.y };
	await swipe(page, [at, { x: at.x + by.x, y: at.y + by.y }], { ms: 60, lift: lifted });
}

test('a tap that wobbles stays a tap, after a drag as before it', async ({ page }) => {
	await startBotGame(page);
	const size = await squareSize(page);
	// A first move by drag, after which chessground would lift a piece at the first touch.
	await swipe(page, [await squareAt(page, 'e2'), await squareAt(page, 'e4')], { ms: 300 });
	await botReplies(page, 1);

	// Held after a wobble: the piece stays on its square, neither following nor lifted.
	const g1 = await squareAt(page, 'g1');
	await wobblyTap(page, 'g1', { x: 0, y: 0 }, { x: 5, y: -4 }, false);
	await page.waitForTimeout(100);
	const held = await page.locator('piece.dragging').boundingBox();
	expect(Math.abs(held!.x + held!.width / 2 - g1.x)).toBeLessThan(1);
	expect(Math.abs(held!.y + held!.height / 2 - g1.y)).toBeLessThan(1);
	expect((await drawnPiece(page)).bottom).toBeGreaterThan(g1.y);
	await lift(page, g1);

	// Near the top of its square, a wobble across the edge plays no move to the square above.
	await wobblyTap(page, 'd2', { x: 0, y: -size / 2 + 3 }, { x: 0, y: -7 });
	await page.waitForTimeout(300);
	await expect(moves(page)).toHaveCount(2);
	await expect(page.locator('square.selected')).toHaveCount(1);

	// The tap selected the pawn; a tap on its square moves it.
	const d4 = await squareAt(page, 'd4');
	await page.touchscreen.tap(d4.x, d4.y);
	await expect(moves(page)).toHaveCount(3);
	await expect(moves(page).nth(2)).toHaveText('d4');
});
