import { expect, test, type Page } from '@playwright/test';
import { Chess } from 'chessops/chess';
import { makeBoardFen } from 'chessops/fen';
import { parsePgn } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { drag, loadPosition, moves, seatFriends, startBotGame } from './app.ts';

/** A game of 44 plies with captures, castling and checks. */
const LONG = {
	pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5 5. O-O d6 6. c3 O-O 7. h3 a6 8. Re1 Ba7 9. Nbd2 Be6 10. Bxe6 fxe6 11. Nf1 d5 12. exd5 exd5 13. Ng3 Qd6 14. Bg5 Nd7 15. Qb3 Rf7 16. Qxd5 Qxd5 17. Nxe5 Ndxe5 18. Rxe5 Qxd3 19. Re8+ Rxe8 20. Bh6 Qd1+ 21. Kh2 Bxf2 22. Nh5 Re2 *',
	start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR',
	ply1: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR',
	/** After 5. O-O. */
	ply9: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1',
	/** After 12... exd5. */
	ply24: 'r2q1rk1/bpp3pp/p1n2n2/3pp3/8/2PP1N1P/PP3PP1/R1BQRNK1',
	end: '6k1/1pp2rpp/p1n4B/7N/8/2P4P/PP2rbPK/R2q4'
};

/** En passant, two promotions with captures, castling. */
const SPECIAL = {
	pgn: '1. e4 d5 2. e5 f5 3. exf6 e6 4. fxg7 Ke7 5. gxh8=Q Nf6 6. Qxf8+ Kxf8 7. Nf3 Nc6 8. Bc4 b5 9. O-O bxc4 *',
	start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR',
	/** After 5. gxh8=Q. */
	ply9: 'rnbq1bnQ/ppp1k2p/4p3/3p4/8/8/PPPP1PPP/RNBQKBNR',
	end: 'r1bq1k2/p1p4p/2n1pn2/3p4/2p5/5N2/PPPP1PPP/RNBQ1RK1'
};

const NAMES: Record<string, string> = {
	p: 'pawn',
	n: 'knight',
	b: 'bishop',
	r: 'rook',
	q: 'queen',
	k: 'king'
};

/** The pieces of a FEN's first field, as `colour role` by square. */
function piecesOf(placement: string): Record<string, string> {
	const out: Record<string, string> = {};
	placement.split('/').forEach((row, i) => {
		let file = 0;
		for (const char of row) {
			if (/\d/.test(char)) file += Number(char);
			else {
				const color = char === char.toUpperCase() ? 'white' : 'black';
				out[`${'abcdefgh'[file]}${8 - i}`] = `${color} ${NAMES[char.toLowerCase()]}`;
				file++;
			}
		}
	});
	return out;
}

/** The pieces chessground shows, by square, leaving out ones fading away. */
function shownPieces(page: Page): Promise<Record<string, string>> {
	return page.evaluate(() => {
		const out: Record<string, string> = {};
		for (const el of document.querySelectorAll('cg-board piece')) {
			const key = (el as HTMLElement & { cgKey?: string }).cgKey;
			const [color, role] = el.className.split(' ');
			if (key && !el.classList.contains('fading')) out[key] = `${color} ${role}`;
		}
		return out;
	});
}

/** The squares tinted as the last move, as chessground keeps hidden squares around. */
function lastMoveSquares(page: Page): Promise<string[]> {
	return page.evaluate(() =>
		[...document.querySelectorAll<HTMLElement>('square.last-move')]
			.filter((el) => el.style.display !== 'none')
			.map((el) => (el as HTMLElement & { cgKey?: string }).cgKey!)
			.sort()
	);
}

const frame = (page: Page) => page.locator('.board-frame');

/** The pieces after the first `ply` moves of `pgn`, as the first field of a FEN. */
function placementAt(pgn: string, ply: number): string {
	const pos = Chess.default();
	const sans = parsePgn(pgn)[0]!.moves.mainline();
	let i = 0;
	for (const node of sans) {
		if (i++ === ply) break;
		pos.play(parseSan(pos, node.san)!);
	}
	return makeBoardFen(pos.board);
}

/** Waits for the board to rest on `placement`. */
async function expectBoard(page: Page, placement: string) {
	await expect(frame(page)).not.toHaveClass(/replaying/);
	await expect.poll(() => shownPieces(page)).toEqual(piecesOf(placement));
}

/**
 * Records what the board shows on every frame from now on: whether a replay runs, the pieces,
 * the last-move squares and the app's arrows.
 */
async function watch(page: Page) {
	await page.evaluate(() => {
		type Frame = { replaying: boolean; pieces: string; lastMove: number; arrows: boolean };
		const frames: Frame[] = [];
		(window as unknown as { frames_: Frame[] }).frames_ = frames;
		const tick = () => {
			const board = document.querySelector('.board-frame')!;
			const pieces = [...document.querySelectorAll('cg-board piece:not(.fading)')]
				.map((el) => `${(el as HTMLElement & { cgKey?: string }).cgKey}${el.className}`)
				.sort()
				.join();
			frames.push({
				replaying: board.classList.contains('replaying'),
				pieces,
				lastMove: [...document.querySelectorAll<HTMLElement>('square.last-move')].filter(
					(el) => el.style.display !== 'none'
				).length,
				arrows: getComputedStyle(board.querySelector('svg.arrows')!).display !== 'none'
			});
			if (frames.length < 600) requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	return () =>
		page.evaluate(
			() =>
				(
					window as unknown as {
						frames_: { replaying: boolean; pieces: string; lastMove: number; arrows: boolean }[];
					}
				).frames_
		);
}

/**
 * The main-line move that leads to `ply`: in the tree beside a wider board, or in the strip of the
 * line's moves under a phone's.
 */
const moveTo = (page: Page, ply: number) =>
	page
		.locator('.tree .mainline > button.move')
		.nth(ply - 1)
		.or(page.locator(`[data-region="strip"] button.move[data-ply="${ply}"]`))
		.filter({ visible: true });

/**
 * Jumps to the start or the end of the line: with the buttons beside a wider board, and on a
 * phone, whose strip steps one move at a time, with the keys.
 */
async function jump(page: Page, to: 'Start' | 'End of line') {
	const button = page.getByRole('button', { name: to, exact: true });
	if (await button.isVisible()) await button.click();
	else await page.keyboard.press(to === 'Start' ? 'Home' : 'End');
}

test.describe('a jump of several moves', () => {
	test('replays a jump of a few moves and lands on the target, its marks shown only at the end', async ({
		page
	}) => {
		await loadPosition(page, LONG.pgn);
		await expectBoard(page, LONG.start);

		const frames = await watch(page);
		await moveTo(page, 3).click();
		await expectBoard(page, placementAt(LONG.pgn, 3));
		await expect.poll(() => lastMoveSquares(page)).toEqual(['f3', 'g1']);

		const seen = await frames();
		const during = seen.filter((f) => f.replaying);
		expect(new Set(during.map((f) => f.pieces)).size).toBeGreaterThan(1);
		expect(during.every((f) => f.lastMove === 0 && !f.arrows)).toBe(true);

		await moveTo(page, 1).click();
		await expectBoard(page, LONG.ply1);
		await expect.poll(() => lastMoveSquares(page)).toEqual(['e2', 'e4']);
	});

	test('goes straight to the target of a longer jump, in one animation', async ({ page }) => {
		await loadPosition(page, LONG.pgn);
		await expectBoard(page, LONG.start);

		const frames = await watch(page);
		await jump(page, 'End of line');
		await expectBoard(page, LONG.end);
		await expect.poll(() => lastMoveSquares(page)).toEqual(['e2', 'e8']);
		await jump(page, 'Start');
		await expectBoard(page, LONG.start);
		await expect.poll(() => lastMoveSquares(page)).toEqual([]);
		const seen = await frames();
		expect(seen.some((f) => f.replaying)).toBe(false);
		// The start, the end and their animations: no position in between ever shows.
		const between = [placementAt(LONG.pgn, 12), placementAt(LONG.pgn, 30)].map((p) =>
			Object.entries(piecesOf(p))
				.map(([square, piece]) => `${square}${piece}`)
				.sort()
				.join()
		);
		const shown = seen.map((f) => f.pieces.replaceAll(/ ?anim| ?fading/g, ''));
		for (const position of between) expect(shown).not.toContain(position);

		await moveTo(page, 24).click();
		await expectBoard(page, LONG.ply24);
		await expect.poll(() => lastMoveSquares(page)).toEqual(['d5', 'e6']);
		await moveTo(page, 9).click();
		await expectBoard(page, LONG.ply9);
		await expect.poll(() => lastMoveSquares(page)).toEqual(['e1', 'g1']);
	});

	test('un-plays en passant, promotions and castling on the way back', async ({ page }) => {
		await loadPosition(page, SPECIAL.pgn);
		// Each jump crosses a special move: en passant at 5, the promotion at 9, castling at 17.
		for (const ply of [3, 6, 9, 7, 4, 6, 9, 15, 18, 15]) {
			await moveTo(page, ply).click();
			await expectBoard(page, placementAt(SPECIAL.pgn, ply));
		}
		await jump(page, 'Start');
		await expectBoard(page, SPECIAL.start);
		await jump(page, 'End of line');
		await expectBoard(page, SPECIAL.end);
	});

	test('turns toward a new target when one comes during a replay', async ({ page }) => {
		await loadPosition(page, LONG.pgn);
		await moveTo(page, 3).click();
		await expect(frame(page)).toHaveClass(/replaying/);
		await moveTo(page, 9).click();
		await expectBoard(page, LONG.ply9);
		await expect.poll(() => lastMoveSquares(page)).toEqual(['e1', 'g1']);

		await moveTo(page, 6).click();
		await expect(frame(page)).toHaveClass(/replaying/);
		await jump(page, 'Start');
		await expectBoard(page, LONG.start);
	});

	test('lands on the last of keys pressed faster than the replays run', async ({
		page,
		isMobile
	}) => {
		test.skip(isMobile, 'keyboard shortcuts are for a desktop keyboard');
		await loadPosition(page, LONG.pgn);
		await page.locator('body').click({ position: { x: 1, y: 1 } });
		for (const key of ['End', 'ArrowLeft', 'ArrowLeft', 'Home', 'End', 'ArrowLeft', 'Home'])
			await page.keyboard.press(key);
		for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
		await page.keyboard.press('End');
		await page.waitForTimeout(60);
		for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
		await expectBoard(page, LONG.ply24);
		await expect.poll(() => lastMoveSquares(page)).toEqual(['d5', 'e6']);
	});

	test('a press on the board puts a replay on its target before it acts', async ({ page }) => {
		await loadPosition(page, LONG.pgn);
		await moveTo(page, 3).click();
		await expectBoard(page, placementAt(LONG.pgn, 3));
		await jump(page, 'Start');
		await expect(frame(page)).toHaveClass(/replaying/);
		const box = (await frame(page).boundingBox())!;
		const size = box.width / 8;
		await page.mouse.click(box.x + 4.5 * size, box.y + 6.5 * size);
		await expectBoard(page, LONG.start);
		await page.mouse.click(box.x + 4.5 * size, box.y + 4.5 * size);
		await expect(moveTo(page, 1)).toHaveClass(/current/);
		await expectBoard(page, LONG.ply1);
	});

	test('jumps straight to the target when the OS asks for reduced motion', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await loadPosition(page, LONG.pgn);
		const frames = await watch(page);
		await jump(page, 'End of line');
		await expectBoard(page, LONG.end);
		await jump(page, 'Start');
		await expectBoard(page, LONG.start);
		const seen = await frames();
		expect(seen.some((f) => f.replaying)).toBe(false);
		expect(new Set(seen.map((f) => f.pieces)).size).toBeLessThanOrEqual(3);
	});
});

/**
 * Notes whether a replay ran when the next press on the board began. Set before the press that
 * starts the replay, so that nothing but the press itself comes between the two.
 */
async function notePress(page: Page) {
	await page.evaluate(() => {
		const board = document.querySelector('.board-frame')!;
		const note = () =>
			((window as unknown as { replayingAtPress: boolean }).replayingAtPress =
				board.classList.contains('replaying'));
		board.addEventListener('mousedown', note, { capture: true, once: true });
	});
	return () =>
		page.evaluate(() => (window as unknown as { replayingAtPress?: boolean }).replayingAtPress);
}

test.describe('back to the game from its history', () => {
	test.use({ serviceWorkers: 'block' });

	test('a move made while the board replays to the game is played', async ({ page }) => {
		await startBotGame(page, 'Pip', { preset: 'Challenge' });
		await drag(page, 'e2e4');
		await expect(moves(page)).toHaveCount(2, { timeout: 15_000 });
		await drag(page, 'g1f3');
		await expect(moves(page)).toHaveCount(4, { timeout: 15_000 });

		await moves(page).first().click();
		const back = page.getByRole('button', { name: 'Back to game' });
		await expect(back).toBeVisible();
		await expect(frame(page)).not.toHaveClass(/replaying/);
		const pressed = await notePress(page);
		await back.click();
		// Two Black moves can neither block c3 nor give check, so the push is always legal.
		await drag(page, 'c2c3');
		expect(await pressed()).toBe(true);
		await expect(moves(page).nth(4)).toHaveText(/c3/);
		await expect.poll(async () => (await shownPieces(page))['c3']).toBe('white pawn');
		await expect(moves(page)).toHaveCount(6, { timeout: 15_000 });
		await expect(frame(page)).not.toHaveClass(/replaying/);
		await expect.poll(() => lastMoveSquares(page)).toHaveLength(2);
	});

	test('a premove made while the board replays to the game plays on the next turn', async ({
		browser
	}) => {
		test.setTimeout(90_000);
		const [ana, bo] = await seatFriends(browser);
		const anaWhite = (await ana.locator('.cg-wrap.orientation-white').count()) > 0;
		const [white, black] = anaWhite ? [ana, bo] : [bo, ana];
		const plan: [Page, string][] = [
			[white, 'e2e4'],
			[black, 'e7e5'],
			[white, 'g1f3'],
			[black, 'b8c6'],
			[white, 'f1c4']
		];
		for (const [i, [page, uci]] of plan.entries()) {
			await drag(page, uci);
			for (const each of [white, black]) await expect(moves(each)).toHaveCount(i + 1);
		}

		// Three moves back, few enough for the way back to replay them.
		await moves(white).nth(1).click();
		await expect(frame(white)).not.toHaveClass(/replaying/);
		const pressed = await notePress(white);
		await white.getByRole('button', { name: 'Back to game' }).click();
		await drag(white, 'd2d3');
		expect(await pressed()).toBe(true);
		await expect(white.locator('square.premove:visible')).toHaveCount(2);
		expect(await shownPieces(white)).toMatchObject({ d3: 'white pawn', c4: 'white bishop' });

		await drag(black, 'g8f6');
		for (const page of [white, black]) await expect(moves(page)).toHaveCount(7);
		await expect(moves(white).nth(6)).toHaveText(/d3/);
		await expect(frame(white)).not.toHaveClass(/replaying/);
		await expect.poll(() => lastMoveSquares(white)).toEqual(['d2', 'd3']);
	});
});
