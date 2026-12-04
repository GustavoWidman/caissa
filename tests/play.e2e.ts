import { expect, test, type Page } from '@playwright/test';
import { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import { makeUci } from 'chessops/util';

const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3'];

async function settle(page: Page) {
	await page.goto('/');
	await expect
		.poll(
			() => page.evaluate(() => navigator.serviceWorker.controller !== null).catch(() => false),
			{
				timeout: 30_000
			}
		)
		.toBe(true);
}

async function startAgainst(page: Page, bot: string, time = 'None') {
	await page.goto('/play');
	await page.getByRole('radio', { name: new RegExp(`^${bot}\\b`) }).click();
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: 'Challenge' }).click();
	await page
		.getByRole('radiogroup', { name: 'Time' })
		.getByRole('radio', { name: time, exact: true })
		.click();
	await page.getByRole('button', { name: `Play ${bot}` }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('cg-board')).toBeVisible();
	// The board takes input once the screen has finished sliding in.
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
}

const moveCount = (page: Page) => page.locator('.move-list button.move').count();

async function point(page: Page, square: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const size = box.width / 8;
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	return { x: box.x + (file + 0.5) * size, y: box.y + (7 - rank + 0.5) * size };
}

async function drag(page: Page, uci: string) {
	const a = await point(page, uci.slice(0, 2));
	const b = await point(page, uci.slice(2, 4));
	await page.mouse.move(a.x, a.y);
	await page.mouse.down();
	for (let i = 1; i <= 8; i++) {
		await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
		await page.waitForTimeout(16);
	}
	await page.mouse.up();
}

async function playOne(page: Page, plan: readonly string[], from: number): Promise<number> {
	const before = await moveCount(page);
	for (let i = from; i < plan.length; i++) {
		await drag(page, plan[i]!);
		const moved = await expect
			.poll(() => moveCount(page), { timeout: 1_000 })
			.toBeGreaterThan(before)
			.then(() => true)
			.catch(() => false);
		if (moved) return i + 1;
	}
	throw new Error('no move in the plan was legal');
}

async function botReplies(page: Page, after: number) {
	await expect.poll(() => moveCount(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(after + 1);
}

test('a game, against a bot or a friend on this device, hides the tab bar on a phone', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'the tab bar is a phone’s');
	const tabs = page.getByRole('navigation', { name: 'Main' });
	await startAgainst(page, 'Pip');
	await expect(tabs).toBeHidden();
	await page.goto('/play');
	await page.getByRole('button', { name: /^A friend on this device/ }).click();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('cg-board')).toBeVisible();
	await expect(tabs).toBeHidden();
});

test('a game against Pip: moves, reload, resign, then it is in the list', async ({ page }) => {
	await settle(page);
	await startAgainst(page, 'Pip');
	let next = 0;
	for (let i = 0; i < 2; i++) {
		next = await playOne(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moveCount(page));
	}
	expect(await moveCount(page)).toBe(4);

	await page.reload();
	await expect(page.locator('.move-list button.move')).toHaveCount(4);
	next = await playOne(page, KNIGHT_SHUFFLE, next);
	await botReplies(page, 5);

	const narrow = (page.viewportSize()?.width ?? 0) < 760;
	if (narrow) await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Resign' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
	await expect(page.getByRole('heading', { name: 'Pip won' })).toBeVisible();

	await page.goto('/games');
	await expect(page.getByText('Pip').filter({ visible: true }).first()).toBeVisible();
});

test('a rematch from the result card opens a new game against the same bot', async ({ page }) => {
	await settle(page);
	await startAgainst(page, 'Pip');
	let next = 0;
	for (let i = 0; i < 2; i++) {
		next = await playOne(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moveCount(page));
	}
	const finished = page.url();
	const narrow = (page.viewportSize()?.width ?? 0) < 760;
	if (narrow) await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Resign' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
	const card = page.getByRole('dialog', { name: 'Pip won' });
	await card.getByRole('button', { name: /Rematch/ }).click();
	await expect(page).not.toHaveURL(finished);
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.getByText('Internal Error')).toHaveCount(0);
	await expect(page.locator('cg-board')).toBeVisible();
	// The colours swap, so the bot opens the new game.
	await expect(page.locator('.cg-wrap.orientation-black')).toBeVisible();
	await botReplies(page, 0);
});

test('a rematch of a timed game opens a new game on the same clock', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await settle(page);
	await startAgainst(page, 'Pip', '5 min');
	let next = 0;
	for (let i = 0; i < 2; i++) {
		next = await playOne(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moveCount(page));
	}
	const finished = page.url();
	const narrow = (page.viewportSize()?.width ?? 0) < 760;
	if (narrow) await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Resign' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
	const card = page.getByRole('dialog', { name: 'Pip won' });
	await card.getByRole('button', { name: /Rematch/ }).click();
	await expect(page).not.toHaveURL(finished);
	await expect(page.getByRole('timer').filter({ visible: true })).toHaveText(['5:00', '5:00']);
	expect(errors).toEqual([]);
});

interface FigureFrame {
	readonly texts: string[];
	/** Where the dialog holding the figures stands, once it has finished coming in. */
	readonly top: number | null;
}

/** Records the text of every element `selector` matches on every animation frame. */
async function filmFigures(page: Page, selector: string) {
	await page.addInitScript((selector) => {
		const frames: FigureFrame[] = [];
		(window as unknown as { figureFrames: FigureFrame[] }).figureFrames = frames;
		const shoot = () => {
			const all = [...document.querySelectorAll<HTMLElement>(selector)];
			const card = all[0]?.closest<HTMLElement>('.result');
			// The card holds still once nothing that carries it animates, as while it opens.
			const carried = (a: Animation) =>
				a.playState === 'running' &&
				a.effect instanceof KeyframeEffect &&
				a.effect.target instanceof Element &&
				!!card &&
				a.effect.target.contains(card);
			const still = !document.getAnimations().some(carried);
			frames.push({
				texts: all.map((el) => el.textContent!.trim()),
				top: card && still ? card.getBoundingClientRect().top : null
			});
			requestAnimationFrame(shoot);
		};
		requestAnimationFrame(shoot);
	}, selector);
}

/** Quiet moves for White, tried in turn, so a game goes on for long without a quick loss. */
const QUIET = ['e2e3', 'g1f3', 'b1c3', 'c3b1', 'a1b1', 'b1a1', 'h1g1', 'g1h1', 'a2a3', 'h2h3'];

/** Every legal move in the game's position, read from its move list, that allows no mate in one. */
async function legalMoves(page: Page): Promise<string[]> {
	const pos = Chess.default();
	for (const san of await page.locator('.move-list button.move').allTextContents())
		pos.play(parseSan(pos, san.trim())!);
	const mates = (after: Chess) =>
		[...after.allDests()].some(([from, dests]) =>
			[...dests].some((to) => {
				const reply = after.clone();
				reply.play({ from, to });
				return reply.isCheckmate();
			})
		);
	const out: string[] = [];
	for (const [from, dests] of pos.allDests())
		for (const to of dests) {
			// chessops writes castling as the king taking its rook, which a drag does not play.
			if (pos.board.king.has(from) && pos.board.rook.has(to)) continue;
			const after = pos.clone();
			after.play({ from, to });
			if (!mates(after)) out.push(makeUci({ from, to }));
		}
	return out;
}

/** Plays `moves` moves, each answered by the bot: the first quiet one that is legal, or any. */
async function playQuietly(page: Page, moves: number) {
	const queue = [...QUIET];
	for (let i = 0; i < moves; i++) {
		const legal = await legalMoves(page);
		const quiet = queue.findIndex((uci) => legal.includes(uci));
		const uci = quiet >= 0 ? queue.splice(quiet, 1)[0]! : legal[0]!;
		if (quiet >= 0) queue.push(uci);
		const before = await moveCount(page);
		await drag(page, uci);
		await expect.poll(() => moveCount(page)).toBe(before + 1);
		await botReplies(page, before + 1);
	}
}

test('the result card sums up the game and hands its analysis to the review', async ({ page }) => {
	test.setTimeout(180_000);
	await filmFigures(page, '.result .accuracy, .result .count, .result .performance');
	await settle(page);
	await startAgainst(page, 'Pip');
	// Ten moves each: the fewest whose accuracy the card sums up.
	await playQuietly(page, 10);

	const narrow = (page.viewportSize()?.width ?? 0) < 760;
	if (narrow) await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Resign' }).click();
	const ended = Date.now();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();

	const card = page.getByRole('dialog', { name: 'Pip won' });
	await expect(card).toContainText('by resignation');
	await expect(card.getByLabel(/^Rating change [+−±]\d+$/)).toBeVisible();
	await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
	await expect(card.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(card.getByLabel('Pip accuracy')).toHaveText(/^\d+\.\d$/);
	test.info().annotations.push({ type: 'accuracy shown', description: `${Date.now() - ended} ms` });
	for (const label of ['Brilliant', 'Great move', 'Best move', 'Mistake', 'Miss', 'Blunder'])
		await expect(card.getByRole('rowheader', { name: label })).toBeVisible();
	await expect(card.getByRole('rowheader', { name: 'Game rating' })).toBeVisible();
	await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
	// Each figure shows a placeholder until the analysis is done, then its final value, and the
	// card holds still meanwhile.
	await page.waitForTimeout(1_000);
	const filmed = await page.evaluate(
		() => (window as unknown as { figureFrames: FigureFrame[] }).figureFrames
	);
	const open = filmed.filter((f) => f.texts.length > 0);
	const final = open.at(-1)!.texts;
	expect(final.every((text) => text !== '')).toBe(true);
	for (const frame of open)
		expect(frame.texts.map((text, i) => (text === '' ? final[i] : text))).toEqual(final);
	const tops = open.flatMap((f) => (f.top === null ? [] : [Math.round(f.top)]));
	expect(new Set(tops)).toEqual(new Set([tops[0]]));

	const workers: string[] = [];
	page.on('worker', (worker) => workers.push(worker.url()));
	await card.getByRole('link', { name: 'Game review' }).click();
	await expect(page).toHaveURL(/\/review\/[^/]+$/);
	await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(page.getByRole('button', { name: 'Start review' })).toBeEnabled();
	await expect(page.getByRole('status')).toHaveCount(0);
	expect(workers).toEqual([]);
});

/** Holds the engine's script, so the bot cannot move until `release` runs. */
async function holdBot(page: Page): Promise<() => void> {
	let release!: () => void;
	const held = new Promise<void>((done) => (release = done));
	await page.route('**/engine/**', async (route) => {
		await held;
		await route.continue();
	});
	return release;
}

/** The pieces chessground shows, by square, leaving out ones fading away. */
function shownPieces(page: Page): Promise<Record<string, string>> {
	return page.evaluate(() => {
		const out: Record<string, string> = {};
		for (const el of document.querySelectorAll('cg-board piece')) {
			const key = (el as HTMLElement & { cgKey?: string }).cgKey;
			if (key && !el.classList.contains('fading')) out[key] = el.className;
		}
		return out;
	});
}

/** Taps a square: a touch on a phone, a click with a mouse. */
async function tap(page: Page, isMobile: boolean, square: string) {
	const at = await point(page, square);
	if (isMobile) await page.touchscreen.tap(at.x, at.y);
	else await page.mouse.click(at.x, at.y);
}

/** Drags a premove and waits for the board to tint `tinted` squares in all. */
async function premove(page: Page, uci: string, tinted: number) {
	await drag(page, uci);
	await expect(page.locator('square.premove:visible')).toHaveCount(tinted);
}

/** Taps the two squares of a premove and waits for the board to tint `tinted` squares in all. */
async function tapPremove(page: Page, isMobile: boolean, uci: string, tinted: number) {
	await tap(page, isMobile, uci.slice(0, 2));
	await tap(page, isMobile, uci.slice(2, 4));
	await expect(page.locator('square.premove:visible')).toHaveCount(tinted);
}

test.describe('premoves', () => {
	test.use({ serviceWorkers: 'block' });

	test('stack while the bot thinks and play one per turn as its moves land', async ({ page }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		await premove(page, 'g1f3', 2);
		await premove(page, 'b1c3', 4);
		const shown = await shownPieces(page);
		expect(shown.f3).toMatch(/white knight/);
		expect(shown.c3).toMatch(/white knight/);
		expect(shown.g1).toBeUndefined();
		expect(shown.b1).toBeUndefined();
		release();
		const moves = page.locator('.move-list button.move');
		await expect(moves.nth(2)).toHaveText(/Nf3/, { timeout: 15_000 });
		await expect(moves.nth(4)).toHaveText(/Nc3/, { timeout: 15_000 });
		await expect(page.locator('square.premove:visible')).toHaveCount(0);
	});

	test('a right-click drops every premove and draws nothing', async ({ page }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		await premove(page, 'd2d4', 2);
		await premove(page, 'b1c3', 4);
		const at = await point(page, 'h4');
		await page.mouse.click(at.x, at.y, { button: 'right' });
		await expect(page.locator('square.premove:visible')).toHaveCount(0);
		await expect(page.locator('square.highlight:visible')).toHaveCount(0);
		const shown = await shownPieces(page);
		expect(shown.d2).toMatch(/white pawn/);
		expect(shown.b1).toMatch(/white knight/);
		release();
		await botReplies(page, 1);
		await expect(page.locator('.move-list button.move')).toHaveCount(2);
	});

	test('taps chain three premoves with one piece, and they play one per turn', async ({
		page,
		isMobile
	}) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		await tapPremove(page, isMobile, 'g1f3', 2);
		await tapPremove(page, isMobile, 'f3g5', 3);
		await tapPremove(page, isMobile, 'g5h3', 4);
		const shown = await shownPieces(page);
		expect(shown.h3).toMatch(/white knight/);
		expect(shown.g1).toBeUndefined();
		release();
		const moves = page.locator('.move-list button.move');
		await expect(moves.nth(2)).toHaveText(/Nf3/, { timeout: 15_000 });
		await expect(moves.nth(4)).toHaveText(/Nx?g5/, { timeout: 15_000 });
		await expect(moves.nth(6)).toHaveText(/Nx?h3/, { timeout: 15_000 });
		await expect(page.locator('square.premove:visible')).toHaveCount(0);
	});

	test('taps premove two pieces, then chain the first again', async ({ page, isMobile }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		await tapPremove(page, isMobile, 'd2d4', 2);
		await tapPremove(page, isMobile, 'g1f3', 4);
		await tapPremove(page, isMobile, 'd4d5', 5);
		const shown = await shownPieces(page);
		expect(shown.d5).toMatch(/white pawn/);
		expect(shown.f3).toMatch(/white knight/);
		release();
	});

	test('a tap on an empty square or the opponent’s piece keeps every premove', async ({
		page,
		isMobile
	}) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		await tapPremove(page, isMobile, 'd2d4', 2);
		await tapPremove(page, isMobile, 'g1f3', 4);
		await tap(page, isMobile, 'h5');
		await tap(page, isMobile, 'e7');
		// With the knight picked up, a tap out of its reach only puts it down.
		await tap(page, isMobile, 'f3');
		await tap(page, isMobile, 'a8');
		await tap(page, isMobile, 'g5');
		await page.waitForTimeout(300);
		await expect(page.locator('square.premove:visible')).toHaveCount(4);
		const shown = await shownPieces(page);
		expect(shown.d4).toMatch(/white pawn/);
		expect(shown.f3).toMatch(/white knight/);
		expect(shown.g5).toBeUndefined();
		await expect(page.getByRole('button', { name: 'Cancel premoves' })).toBeVisible();
		release();
		const moves = page.locator('.move-list button.move');
		await expect(moves.nth(2)).toHaveText(/d4/, { timeout: 15_000 });
	});

	test('a tap premoves onto a square another premove uses', async ({ page, isMobile }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		// The square a premove left.
		await tapPremove(page, isMobile, 'd2d4', 2);
		await tapPremove(page, isMobile, 'd1d2', 3);
		expect((await shownPieces(page)).d2).toMatch(/white queen/);
		// The square a premove lands on, held by the player's piece: a recapture there.
		await tapPremove(page, isMobile, 'g1f3', 5);
		await tapPremove(page, isMobile, 'g2f3', 6);
		expect((await shownPieces(page)).f3).toMatch(/white pawn/);
		release();
	});

	test('a piece picked up stays up while the queue plays, and taps premove it', async ({
		page,
		isMobile
	}) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		await tapPremove(page, isMobile, 'g1f3', 2);
		await tap(page, isMobile, 'b1');
		await expect(page.locator('square.selected')).toHaveCount(1);
		const moves = page.locator('.move-list button.move');
		release();
		await expect(moves.nth(2)).toHaveText(/Nf3/, { timeout: 15_000 });
		await expect(page.locator('square.selected')).toHaveCount(1);
		await tap(page, isMobile, 'c3');
		await expect(moves.nth(4)).toHaveText(/Nc3/, { timeout: 15_000 });
	});

	test('a drag premoves the piece a premove moved, as a tap does', async ({ page }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		await premove(page, 'g1f3', 2);
		await premove(page, 'f3g5', 3);
		expect((await shownPieces(page)).g5).toMatch(/white knight/);
		release();
	});

	test('the message area counts the premoves, and its button drops them all', async ({ page }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		const cancel = page.getByRole('button', { name: 'Cancel premoves' });
		await expect(cancel).toHaveCount(0);
		await premove(page, 'd2d4', 2);
		await premove(page, 'b1c3', 4);
		await expect(page.getByRole('status').filter({ hasText: 'premoves queued' })).toContainText(
			'2'
		);
		const board = await page.locator('cg-board').boundingBox();
		await cancel.click();
		await expect(page.locator('square.premove:visible')).toHaveCount(0);
		await expect(cancel).toHaveCount(0);
		expect(await page.locator('cg-board').boundingBox()).toEqual(board);
		release();
	});

	test('a premove lands on your own piece, to recapture there', async ({ page, isMobile }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(page.locator('.move-list button.move')).toHaveCount(1);
		await tap(page, isMobile, 'd1');
		await tap(page, isMobile, 'd2');
		await expect(page.locator('square.premove:visible')).toHaveCount(2);
		expect((await shownPieces(page)).d2).toMatch(/white queen/);
		release();
	});
});

test('the undefended overlay turns on from the aids sheet', async ({ page }) => {
	await settle(page);
	await startAgainst(page, 'Pip');
	await expect(page.locator('.aid-undefended')).toHaveCount(0);
	await page.getByRole('button', { name: 'Aids' }).click();
	const sheet = page.getByRole('dialog', { name: 'Aids' });
	await sheet.getByText('Undefended pieces').click();
	await expect(sheet.getByRole('switch', { name: 'Undefended pieces' })).toBeChecked();
	await page.keyboard.press('Escape');
	await expect(page.locator('.aid-undefended').first()).toBeAttached();
});

test.describe('drawing with the left button', () => {
	async function altDrag(page: Page, from: string, to: string) {
		await page.keyboard.down('Alt');
		await drag(page, `${from}${to}`);
		await page.keyboard.up('Alt');
	}

	test('draws an arrow and tints a square while Alt is held', async ({ page }) => {
		await startAgainst(page, 'Pip');
		await altDrag(page, 'd4', 'd6');
		await expect(page.locator('.arrows path')).toHaveCount(1);
		await altDrag(page, 'h4', 'h4');
		await expect(page.locator('square.highlight:visible')).toHaveCount(1);
	});

	test('draws nothing once the setting is off', async ({ page, isMobile }) => {
		test.skip(isMobile, 'the drawing key is set with a keyboard and a mouse');
		await page.goto('/more/gameplay');
		await page
			.getByRole('radiogroup', { name: 'Draw with left click while holding' })
			.getByRole('radio', { name: 'Off' })
			.click();
		// The setting is written to IndexedDB before the page that reads it loads.
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						new Promise<unknown>((done) => {
							const open = indexedDB.open('caissa');
							open.onsuccess = () => {
								const store = open.result.transaction('settings').objectStore('settings');
								const get = store.get('settings');
								get.onsuccess = () => {
									done(get.result?.drawKey);
									open.result.close();
								};
							};
						})
				)
			)
			.toBe('off');
		await startAgainst(page, 'Pip');
		await altDrag(page, 'd4', 'd6');
		await altDrag(page, 'h4', 'h4');
		await expect(page.locator('.arrows path')).toHaveCount(0);
		await expect(page.locator('square.highlight:visible')).toHaveCount(0);
	});
});
