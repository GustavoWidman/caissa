import { expect, test, type Page } from '@playwright/test';
import {
	botReplies,
	clickTool,
	playFromPlan,
	playQuietly,
	resign,
	drag,
	installed,
	moves,
	open,
	squareAt,
	startBotGame,
	startLocalGame,
	storedSetting
} from './app.ts';

const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3'];

/** A rated game against `bot` with no clock, or the clock `time` names. */
const startAgainst = (page: Page, bot: string, time = 'None') =>
	startBotGame(page, bot, { preset: 'Challenge', time });

test('a game, against a bot or a friend on this device, hides the tab bar on a phone', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'the tab bar is a phone’s');
	const tabs = page.getByRole('navigation', { name: 'Main' });
	await startAgainst(page, 'Pip');
	await expect(tabs).toBeHidden();
	await startLocalGame(page);
	await expect(tabs).toBeHidden();
});

test('a game against Pip: moves, reload, resign, then it is in the list', async ({ page }) => {
	await installed(page);
	await startAgainst(page, 'Pip');
	let next = 0;
	for (let i = 0; i < 2; i++) {
		next = await playFromPlan(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moves(page).count());
	}
	expect(await moves(page).count()).toBe(4);

	await page.reload();
	await expect(moves(page)).toHaveCount(4);
	next = await playFromPlan(page, KNIGHT_SHUFFLE, next);
	await botReplies(page, 5);

	await resign(page);
	await expect(page.getByRole('heading', { name: 'Pip won' })).toBeVisible();

	await open(page, 'games');
	await expect(page.getByText('Pip').filter({ visible: true }).first()).toBeVisible();
});

test('a rematch from the result card opens a new game against the same bot', async ({ page }) => {
	await installed(page);
	await startAgainst(page, 'Pip');
	let next = 0;
	for (let i = 0; i < 2; i++) {
		next = await playFromPlan(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moves(page).count());
	}
	const finished = page.url();
	await resign(page);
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
	await installed(page);
	await startAgainst(page, 'Pip', '5 min');
	let next = 0;
	for (let i = 0; i < 2; i++) {
		next = await playFromPlan(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moves(page).count());
	}
	const finished = page.url();
	await resign(page);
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

test('the result card sums up the game and hands its analysis to the review', async ({ page }) => {
	test.setTimeout(180_000);
	await filmFigures(page, '.result .accuracy, .result .count, .result .performance');
	await installed(page);
	await startAgainst(page, 'Pip');
	// Ten moves each: the fewest whose accuracy the card sums up.
	await playQuietly(page, 10);

	await clickTool(page, 'Resign');
	const ended = Date.now();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();

	const card = page.getByRole('dialog', { name: 'Pip won' });
	await expect(card).toContainText('by resignation');
	// The player's first rated game, which sets the rating.
	await expect(card.getByLabel('First rating')).toBeVisible();
	await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
	await expect(card.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(card.getByLabel('Pip accuracy')).toHaveText(/^\d+\.\d$/);
	test.info().annotations.push({ type: 'accuracy shown', description: `${Date.now() - ended} ms` });
	for (const label of ['Brilliant', 'Great move', 'Best move', 'Mistake', 'Miss', 'Blunder'])
		await expect(card.getByRole('rowheader', { name: label })).toBeVisible();
	await expect(card.getByRole('rowheader', { name: 'Game rating' })).toBeVisible();
	await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
	// The figures show blank until every position has an evaluation, then all at once, and stay
	// as they refine; the card holds still meanwhile.
	await page.waitForTimeout(1_000);
	const filmed = await page.evaluate(
		() => (window as unknown as { figureFrames: FigureFrame[] }).figureFrames
	);
	const open = filmed.filter((f) => f.texts.length > 0);
	const shown = open.findIndex((f) => f.texts.every((text) => text !== ''));
	expect(shown).toBeGreaterThanOrEqual(0);
	for (const frame of open.slice(0, shown))
		expect(frame.texts.every((text) => text === '')).toBe(true);
	for (const frame of open.slice(shown))
		expect(frame.texts.every((text) => text !== '')).toBe(true);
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
	const at = await squareAt(page, square);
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
		await expect(moves(page)).toHaveCount(1);
		await premove(page, 'g1f3', 2);
		await premove(page, 'b1c3', 4);
		const shown = await shownPieces(page);
		expect(shown.f3).toMatch(/white knight/);
		expect(shown.c3).toMatch(/white knight/);
		expect(shown.g1).toBeUndefined();
		expect(shown.b1).toBeUndefined();
		release();
		await expect(moves(page).nth(2)).toHaveText(/Nf3/, { timeout: 15_000 });
		await expect(moves(page).nth(4)).toHaveText(/Nc3/, { timeout: 15_000 });
		await expect(page.locator('square.premove:visible')).toHaveCount(0);
	});

	test('a right-click drops every premove and draws nothing', async ({ page }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(moves(page)).toHaveCount(1);
		await premove(page, 'd2d4', 2);
		await premove(page, 'b1c3', 4);
		const at = await squareAt(page, 'h4');
		await page.mouse.click(at.x, at.y, { button: 'right' });
		await expect(page.locator('square.premove:visible')).toHaveCount(0);
		await expect(page.locator('square.highlight:visible')).toHaveCount(0);
		const shown = await shownPieces(page);
		expect(shown.d2).toMatch(/white pawn/);
		expect(shown.b1).toMatch(/white knight/);
		release();
		await botReplies(page, 1);
		await expect(moves(page)).toHaveCount(2);
	});

	test('taps chain three premoves with one piece, and they play one per turn', async ({
		page,
		isMobile
	}) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(moves(page)).toHaveCount(1);
		// The knight never stands where Pip could take it before its next premove plays: no black
		// piece reaches f3 in one move, nor g1 in two.
		await tapPremove(page, isMobile, 'g1f3', 2);
		await tapPremove(page, isMobile, 'f3g1', 2);
		await tapPremove(page, isMobile, 'g1h3', 3);
		const shown = await shownPieces(page);
		expect(shown.h3).toMatch(/white knight/);
		expect(shown.g1).toBeUndefined();
		release();
		await expect(moves(page).nth(2)).toHaveText(/Nf3/, { timeout: 15_000 });
		await expect(moves(page).nth(4)).toHaveText(/Ng1/, { timeout: 15_000 });
		await expect(moves(page).nth(6)).toHaveText(/Nx?h3/, { timeout: 15_000 });
		await expect(page.locator('square.premove:visible')).toHaveCount(0);
	});

	test('taps premove two pieces, then chain the first again', async ({ page, isMobile }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(moves(page)).toHaveCount(1);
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
		await expect(moves(page)).toHaveCount(1);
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
		await expect(moves(page).nth(2)).toHaveText(/d4/, { timeout: 15_000 });
	});

	test('a tap premoves onto a square another premove uses', async ({ page, isMobile }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(moves(page)).toHaveCount(1);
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
		await expect(moves(page)).toHaveCount(1);
		await tapPremove(page, isMobile, 'g1f3', 2);
		await tap(page, isMobile, 'b1');
		await expect(page.locator('square.selected')).toHaveCount(1);
		release();
		await expect(moves(page).nth(2)).toHaveText(/Nf3/, { timeout: 15_000 });
		await expect(page.locator('square.selected')).toHaveCount(1);
		await tap(page, isMobile, 'c3');
		await expect(moves(page).nth(4)).toHaveText(/Nc3/, { timeout: 15_000 });
	});

	test('a drag premoves the piece a premove moved, as a tap does', async ({ page }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(moves(page)).toHaveCount(1);
		await premove(page, 'g1f3', 2);
		await premove(page, 'f3g5', 3);
		expect((await shownPieces(page)).g5).toMatch(/white knight/);
		release();
	});

	test('the message area counts the premoves, and its button drops them all', async ({ page }) => {
		const release = await holdBot(page);
		await startAgainst(page, 'Pip');
		await drag(page, 'e2e4');
		await expect(moves(page)).toHaveCount(1);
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
		await expect(moves(page)).toHaveCount(1);
		await tap(page, isMobile, 'd1');
		await tap(page, isMobile, 'd2');
		await expect(page.locator('square.premove:visible')).toHaveCount(2);
		expect((await shownPieces(page)).d2).toMatch(/white queen/);
		release();
	});
});

test('the undefended overlay turns on from the options sheet', async ({ page }) => {
	await installed(page);
	await startAgainst(page, 'Pip');
	await expect(page.locator('.aid-undefended')).toHaveCount(0);
	await page.getByRole('button', { name: 'Options' }).click();
	const sheet = page.getByRole('dialog', { name: 'Options' });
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
		await open(page, 'gameplay');
		await page
			.getByRole('radiogroup', { name: 'Draw with left click while holding' })
			.getByRole('radio', { name: 'Off' })
			.click();
		// The setting is written to IndexedDB before the page that reads it loads.
		await expect.poll(() => storedSetting(page, 'drawKey')).toBe('off');
		await startAgainst(page, 'Pip');
		await altDrag(page, 'd4', 'd6');
		await altDrag(page, 'h4', 'h4');
		await expect(page.locator('.arrows path')).toHaveCount(0);
		await expect(page.locator('square.highlight:visible')).toHaveCount(0);
	});
});

test('the result card sets its game ratings midway between the tallies and the actions, and its players clear the accuracies', async ({
	page
}) => {
	test.setTimeout(120_000);
	await startAgainst(page, 'Pip');
	await playQuietly(page, 10);
	await resign(page);
	const card = page.getByRole('dialog', { name: 'Pip won' });
	await expect(card.getByRole('rowheader', { name: 'Game rating' })).toBeVisible();
	await page.waitForTimeout(1_500);

	const box = (selector: string) =>
		card
			.locator(selector)
			.first()
			.evaluate((el) => {
				const r = el.getBoundingClientRect();
				return { top: r.top, bottom: r.bottom };
			});
	const well = await card
		.locator('.class-row')
		.last()
		.evaluate((el) => el.getBoundingClientRect().bottom);
	const rating = await card
		.locator('tfoot .performance')
		.first()
		.evaluate((el) => {
			const range = document.createRange();
			range.selectNodeContents(el);
			const r = range.getBoundingClientRect();
			return { top: r.top, bottom: r.bottom };
		});
	const actions = await box('.actions');
	const middle = (rating.top + rating.bottom) / 2;
	expect(
		Math.abs(middle - (well + actions.top) / 2),
		'game ratings off the middle'
	).toBeLessThanOrEqual(2);
	expect(rating.top - well, 'room over the game ratings').toBeGreaterThanOrEqual(20);
	expect(actions.top - rating.bottom, 'room under the game ratings').toBeGreaterThanOrEqual(20);

	const avatar = await box('thead .avatar');
	const accuracy = await box('.accuracy-row .accuracy');
	expect(
		accuracy.top - avatar.bottom,
		'room between the players and the accuracies'
	).toBeGreaterThanOrEqual(14);
});
