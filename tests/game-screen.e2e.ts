import { expect, test, type Page } from '@playwright/test';
import { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import { makeUci } from 'chessops/util';

const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3'];

test.use({ serviceWorkers: 'block' });

async function startAgainst(page: Page, bot: string, time = 'None') {
	await page.goto('/play');
	await page.getByRole('radio', { name: new RegExp(`^${bot}\\b`) }).click();
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: 'Challenge' }).click();
	await page.getByRole('radio', { name: 'White', exact: true }).click();
	await page
		.getByRole('radiogroup', { name: 'Time' })
		.getByRole('radio', { name: time, exact: true })
		.click();
	await page.getByRole('button', { name: `Play ${bot}` }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('cg-board')).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
}

const moveCount = (page: Page) => page.locator('.move-list button.move').count();

async function point(page: Page, square: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const black = await page.locator('.cg-wrap.orientation-black').count();
	const size = box.width / 8;
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	const [x, y] = black ? [7 - file, rank] : [file, 7 - rank];
	return { x: box.x + (x + 0.5) * size, y: box.y + (y + 0.5) * size };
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

/** Plays `rounds` moves of the shuffle, each answered by the bot. */
async function shuffle(page: Page, rounds: number) {
	let next = 0;
	for (let i = 0; i < rounds; i++) {
		next = await playOne(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moveCount(page));
	}
}

/** Starts recording `probe`'s answer on every animation frame; `stop` hands the answers over. */
async function film<T>(page: Page, probe: () => T) {
	await page.evaluate((src) => {
		const read = new Function(`return (${src})()`) as () => unknown;
		const frames: unknown[] = [];
		(window as unknown as { film: unknown[] }).film = frames;
		const shoot = () => {
			frames.push(read());
			if ((window as unknown as { film: unknown[] }).film === frames) requestAnimationFrame(shoot);
		};
		requestAnimationFrame(shoot);
	}, probe.toString());
	return () =>
		page.evaluate(() => {
			const w = window as unknown as { film: unknown[] | null };
			const frames = w.film ?? [];
			w.film = null;
			return frames as T[];
		});
}

/** WCAG contrast between two `rgb()` colours. */
function contrast(a: string, b: string): number {
	const lum = (rgb: string) => {
		const [r, g, b] = rgb
			.match(/\d+(\.\d+)?/g)!
			.slice(0, 3)
			.map(Number) as [number, number, number];
		const lin = (c: number) =>
			c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
		return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
	};
	const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
}

test('a clock’s digits stay readable on every frame as the turn passes', async ({ page }) => {
	await startAgainst(page, 'Pip', '5 min');
	const stop = await film(page, () =>
		[...document.querySelectorAll<HTMLElement>('[role=timer]')]
			.filter((el) => el.offsetParent)
			.map((el) => {
				const style = getComputedStyle(el);
				return [style.color, style.backgroundColor];
			})
	);
	await playOne(page, KNIGHT_SHUFFLE, 0);
	await botReplies(page, 1);
	await page.waitForTimeout(500);
	const frames = await stop();
	expect(frames.length).toBeGreaterThan(10);
	const worst = Math.min(...frames.flat().map(([text, face]) => contrast(text!, face!)));
	expect(worst).toBeGreaterThan(3);
});

/** Resigns from the game screen: from the toolbar on a wider screen, the More sheet on a phone. */
async function resign(page: Page) {
	if ((page.viewportSize()?.width ?? 0) < 760)
		await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Resign' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
}

test('a rematch fades into a new game with colours swapped, and the bot greets it as a rematch', async ({
	page
}) => {
	await startAgainst(page, 'Pip');
	await expect(page.getByText('Hi! Which one is the horse again?').first()).toBeVisible();
	await shuffle(page, 1);
	await resign(page);
	const card = page.getByRole('dialog', { name: 'Pip won' });
	const finished = page.url();
	const stop = await film(page, () => document.documentElement.dataset.navigation ?? '');
	await card.getByRole('button', { name: 'Rematch' }).click();
	await expect(page).not.toHaveURL(finished);
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	expect(new Set(await stop())).toContain('fade');
	await expect(page.locator('.cg-wrap.orientation-black')).toBeVisible();
	await expect(page.getByText('Back for more?').first()).toBeVisible();
	await expect(page.getByText('Hi! Which one is the horse again?')).toHaveCount(0);
});

test('confirming Resign keeps the page dimmed from the question to the result', async ({
	page
}) => {
	await startAgainst(page, 'Pip');
	await shuffle(page, 1);
	if ((page.viewportSize()?.width ?? 0) < 760)
		await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Resign' }).click();
	const question = page.getByRole('dialog', { name: 'Resign this game?' });
	await expect(question).toBeVisible();
	await page.waitForTimeout(400);
	// How much the open dialogs' backdrops dim the page together, 1 for one at full strength.
	const stop = await film(page, () => {
		const clear = [...document.querySelectorAll('dialog[open]')].reduce(
			(left, dialog) => left * (1 - Number(getComputedStyle(dialog, '::backdrop').opacity)),
			1
		);
		return 1 - clear;
	});
	await question.getByRole('button', { name: 'Resign' }).click();
	await expect(page.getByRole('dialog', { name: 'Pip won' })).toBeVisible();
	await page.waitForTimeout(600);
	const dims = await stop();
	expect(dims.at(-1)).toBeGreaterThan(0.99);
	expect(Math.min(...dims)).toBeGreaterThan(0.6);
});

test('a game too short to judge ends on a plain line, and its choices show once', async ({
	page
}) => {
	await startAgainst(page, 'Pip');
	await shuffle(page, 2);
	await resign(page);
	const card = page.getByRole('dialog', { name: 'Pip won' });
	await expect(card.getByText('Too short for an accuracy or a game rating.')).toBeVisible();
	await expect(card.getByRole('table')).not.toContainText('Accuracy');
	await expect(card.getByRole('table')).not.toContainText('Game rating');

	// The card's choices are the only ones while it is open, and pass to the controls as it closes.
	await expect(page.getByRole('link', { name: 'Game review' })).toHaveCount(1);
	await expect(page.getByRole('button', { name: 'Rematch' })).toHaveCount(1);
	await expect(page.getByRole('link', { name: 'New bot' })).toHaveCount(1);
	await card.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	const controls = page.locator('[data-region="controls"]');
	await expect(controls.getByRole('link', { name: 'Game review' })).toBeVisible();
	await expect(controls.getByRole('button', { name: 'Rematch' })).toBeVisible();
	await expect(controls.getByRole('link', { name: 'New bot' })).toBeVisible();
});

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

test.describe('the result card on a phone', () => {
	test.skip(({ isMobile }) => !isMobile, 'a phone shows the card as a sheet');
	test.setTimeout(180_000);

	/** The card's content fits it, and every choice lies whole between the safe areas. */
	async function expectFits(page: Page) {
		const card = page.getByRole('dialog', { name: 'Pip won' });
		const [scroll, client] = await card
			.locator('.body')
			.evaluate((body) => [body.scrollHeight, body.clientHeight]);
		expect(scroll).toBeLessThanOrEqual(client + 1);
		const { height } = page.viewportSize()!;
		for (const name of ['Game review', 'Rematch', 'New bot']) {
			const box = (await card
				.getByRole(name === 'Rematch' ? 'button' : 'link', { name })
				.boundingBox())!;
			expect(box.y, name).toBeGreaterThanOrEqual(47);
			expect(box.y + box.height, name).toBeLessThanOrEqual(height - 34);
		}
	}

	test('fits a small phone and a large one, while the analysis runs and after', async ({
		page
	}) => {
		await startAgainst(page, 'Pip');
		// An iPhone's status bar and home indicator.
		await page.addStyleTag({ content: ':root { --safe-top: 47px; --safe-bottom: 34px; }' });
		await playQuietly(page, 10);
		await page.setViewportSize({ width: 375, height: 667 });
		await resign(page);
		const card = page.getByRole('dialog', { name: 'Pip won' });
		await expect(card.getByText('Analysing the game')).toBeVisible();
		await page.waitForTimeout(600);
		await expectFits(page);
		await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'false', {
			timeout: 60_000
		});
		await expect(card.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
		await page.waitForTimeout(600);
		await expectFits(page);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.waitForTimeout(300);
		await expectFits(page);
	});
});

test('the move strip shows the move on the board whole, clear of its faded edges', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'the moves stand in a strip under the board on a phone');
	test.setTimeout(120_000);
	await startAgainst(page, 'Pip');
	const strip = page.locator('[data-region="strip"] .move-list');
	for (let i = 0; i < 8; i++) {
		await playQuietly(page, 1);
		await page.waitForTimeout(800);
		const box = (await strip.boundingBox())!;
		const move = (await strip.locator('button.move.current').boundingBox())!;
		const fade = await strip.evaluate((el) =>
			parseFloat(getComputedStyle(el).getPropertyValue('--fade'))
		);
		expect(fade).toBeGreaterThan(0);
		expect(move.x).toBeGreaterThanOrEqual(box.x + fade - 1);
		expect(move.x + move.width).toBeLessThanOrEqual(box.x + box.width - fade + 1);
	}
	// The strip scrolls once the moves outgrow it, and fades rather than slices at its edges.
	expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
	expect(await strip.evaluate((el) => getComputedStyle(el).maskImage)).toContain('gradient');
});

test('the game screen holds its title, keeps the bot’s line off the board’s edge, and steps back clear of the board', async ({
	page,
	isMobile
}) => {
	await startAgainst(page, 'Pip');
	const message = page.locator('[data-region="message"]');
	const greeting = page.getByText('Hi! Which one is the horse again?');
	await expect(greeting).toBeVisible();
	// The bot speaks in the message area, on a phone and a wider screen alike.
	const said = (await greeting.boundingBox())!;
	const area = (await message.boundingBox())!;
	expect(said.y).toBeGreaterThanOrEqual(area.y);
	expect(said.y + said.height).toBeLessThanOrEqual(area.y + area.height + 1);
	if (!isMobile) await expect(page.getByText('No moves yet')).toHaveCount(0);

	const title = page.locator('.navbar .title').filter({ visible: true });
	const before = isMobile ? (await title.boundingBox())!.y : 0;
	await shuffle(page, 1);
	if (isMobile) {
		await expect(page.locator('.navbar .opening').filter({ visible: true })).toContainText(/\w/);
		expect((await title.boundingBox())!.y).toBe(before);
	}

	// Looking back, the way back to the game stands clear of the board, not over its pieces.
	await page.locator('.move-list button.move').filter({ visible: true }).first().click();
	const back = page.getByRole('button', { name: 'Back to game' });
	await expect(back).toBeVisible();
	const board = (await page.locator('cg-board').boundingBox())!;
	const button = (await back.boundingBox())!;
	const below = button.y >= board.y + board.height;
	const beside = button.x >= board.x + board.width;
	expect(below || beside).toBe(true);
});
