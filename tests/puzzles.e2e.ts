import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { Chess } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSquare, makeUci, parseUci } from 'chessops/util';

/** Every shipped puzzle by id, read from the shards the build serves. */
const SOLUTIONS = new Map<string, { fen: string; moves: string[]; themes: string[] }>();
const THEMES: string[] = JSON.parse(readFileSync('src/lib/puzzles/catalog.json', 'utf8')).themes;
for (const file of readdirSync('static/lichess-puzzles').filter((f) => f.endsWith('.json'))) {
	const { puzzles } = JSON.parse(readFileSync(`static/lichess-puzzles/${file}`, 'utf8')) as {
		puzzles: [string, string, string, number, number, number[]][];
	};
	for (const [id, fen, moves, , , themes] of puzzles)
		SOLUTIONS.set(id, { fen, moves: moves.split(' '), themes: themes.map((i) => THEMES[i]!) });
}

/** Where the puzzles are solved. */
const SOLVE = '/puzzles/solve';

const stage = (page: Page) => page.locator('[data-puzzle][data-ready]');

/** The puzzle on the board, once it waits for the player's move. */
async function dealt(page: Page) {
	await expect(stage(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
	const id = (await stage(page).getAttribute('data-puzzle'))!;
	const puzzle = SOLUTIONS.get(id);
	expect(puzzle, `puzzle ${id} is shipped`).toBeDefined();
	return { id, ...puzzle! };
}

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
	const piece = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[uci[4] ?? ''];
	if (piece) await page.getByRole('dialog', { name: 'Promote to' }).getByLabel(piece).click();
}

/**
 * A legal move off the solution that does not mate, from the position the player faces. A
 * promotion is passed over, and so is castling, which chessops writes as the king taking its rook.
 */
function wrongMove(fen: string, moves: readonly string[]): string {
	const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
	pos.play(parseUci(moves[0]!)!);
	for (const [from, dests] of pos.allDests())
		for (const to of dests) {
			const uci = makeUci({ from, to });
			const promotes = pos.board.pawn.has(from) && (to >> 3 === 0 || to >> 3 === 7);
			const castles = pos.board.king.has(from) && pos.board.rook.has(to);
			if (uci === moves[1] || promotes || castles) continue;
			const after = pos.clone();
			after.play({ from, to });
			if (!after.isCheckmate()) return uci;
		}
	throw new Error(`no wrong move in ${makeFen(pos.toSetup())}`);
}

/** Whether the store holds the puzzle as over. */
function storedDone(page: Page, id: string): Promise<boolean> {
	return page.evaluate(
		(id) =>
			new Promise<boolean>((done) => {
				const open = indexedDB.open('caissa');
				open.onsuccess = () => {
					const get = open.result.transaction('puzzles').objectStore('puzzles').get(id);
					get.onsuccess = () => {
						done(get.result?.done === true);
						open.result.close();
					};
				};
			}),
		id
	);
}

const rating = (page: Page) => page.locator('.score .rating').filter({ visible: true });

/** A board frame: the pieces in motion, and every piece as "square colour role", sorted. */
interface BoardFrame {
	readonly moving: number;
	readonly pieces: string;
	readonly orientation: string;
}

/** Records the board as shown on every animation frame from the next page load on. */
async function filmBoard(page: Page) {
	await page.addInitScript(() => {
		const frames: BoardFrame[] = [];
		(window as unknown as { boardFrames: BoardFrame[] }).boardFrames = frames;
		const shoot = () => {
			const board = document.querySelector('cg-board');
			const pieces = [...(board?.querySelectorAll('piece:not(.fading)') ?? [])]
				.filter((piece) => getComputedStyle(piece).visibility !== 'hidden')
				.map((piece) => {
					const [color, role] = piece.classList;
					return `${(piece as HTMLElement & { cgKey: string }).cgKey} ${color} ${role}`;
				});
			frames.push({
				moving: board?.querySelectorAll('piece.anim').length ?? 0,
				pieces: pieces.sort().join(','),
				orientation: board?.closest('.orientation-black') ? 'black' : 'white'
			});
			requestAnimationFrame(shoot);
		};
		requestAnimationFrame(shoot);
	});
}

/** The frames filmed since the last call. */
function frames(page: Page): Promise<BoardFrame[]> {
	return page.evaluate(() => {
		const all = (window as unknown as { boardFrames: BoardFrame[] }).boardFrames;
		return all.splice(0, all.length);
	});
}

/** The frames filmed until the board holds `pieces` still. */
async function filmUntilStill(page: Page, pieces: string): Promise<BoardFrame[]> {
	const shot: BoardFrame[] = [];
	await expect
		.poll(async () => {
			shot.push(...(await frames(page)));
			return shot.at(-1);
		})
		.toMatchObject({ moving: 0, pieces });
	return shot;
}

/** The pieces of a position as a board frame lists them, after `moves` from `fen`. */
function piecesOf(fen: string, moves: readonly string[] = []): string {
	const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
	for (const uci of moves) pos.play(parseUci(uci)!);
	return [...pos.board]
		.map(([square, piece]) => `${makeSquare(square)} ${piece.color} ${piece.role}`)
		.sort()
		.join(',');
}

/** The pieces of the solver's side, which the board shows from below. */
const solverOf = (fen: string) => (fen.split(' ')[1] === 'w' ? 'black' : 'white');

/**
 * Whether the board showed the puzzle at once, from the solver's side, in place: the first
 * pieces it showed after `before` are the puzzle's, and only the opponent's set-up move moved.
 */
function expectShownInPlace(
	shot: readonly BoardFrame[],
	puzzle: { fen: string; moves: readonly string[] },
	before: string
) {
	// A puzzle that follows another takes its place without a blank board in between.
	if (before) expect(shot.filter((f) => f.pieces === '')).toEqual([]);
	const shown = shot.filter((f) => f.pieces !== '' && f.pieces !== before);
	expect(shown[0]?.pieces).toBe(piecesOf(puzzle.fen));
	expect(shown[0]?.orientation).toBe(solverOf(puzzle.fen));
	expect(shown.at(-1)?.pieces).toBe(piecesOf(puzzle.fen, puzzle.moves.slice(0, 1)));
	expect(new Set(shown.map((f) => f.pieces)).size).toBe(2);
	expect(Math.max(...shot.map((f) => f.moving))).toBeLessThanOrEqual(2);
}

test.describe('puzzles', () => {
	test.use({ serviceWorkers: 'block' });

	test('solves a puzzle, which raises the rating, then deals the next', async ({ page }) => {
		await page.goto(SOLVE);
		await expect(rating(page)).toHaveText('1500');
		const puzzle = await dealt(page);
		for (let i = 1; i < puzzle.moves.length; i += 2) {
			await drag(page, puzzle.moves[i]!);
			if (i + 2 >= puzzle.moves.length) break;
			// The board takes the next move once the opponent's reply is in.
			await expect(stage(page)).toHaveAttribute('data-ready', 'false');
			await expect(stage(page)).toHaveAttribute('data-ready', 'true');
		}
		await expect(page.getByText('Solved!')).toBeVisible();
		await expect(page.locator('.score .change').filter({ visible: true })).toHaveText(/^\+\d+$/);
		await expect.poll(async () => Number(await rating(page).textContent())).toBeGreaterThan(1500);
		await expect(page.getByRole('list', { name: 'Latest puzzles' })).toContainText('Solved');
		await expect(page.getByRole('link', { name: `Puzzle ${puzzle.id}` })).toBeVisible();

		await page.getByRole('button', { name: 'Next puzzle' }).click();
		const next = await dealt(page);
		expect(next.id).not.toBe(puzzle.id);
	});

	test('fails a puzzle on a wrong move, then retries or shows the solution', async ({ page }) => {
		await page.goto(SOLVE);
		const puzzle = await dealt(page);
		await drag(page, wrongMove(puzzle.fen, puzzle.moves));
		await expect(page.getByText('That’s not the move.')).toBeVisible();
		await expect.poll(async () => Number(await rating(page).textContent())).toBeLessThan(1500);

		await page.getByRole('button', { name: 'Retry' }).click();
		await expect(page.getByText('Try again')).toBeVisible();
		await expect(stage(page)).toHaveAttribute('data-ready', 'true');

		// The tools come back in place of the choice.
		const tools = page.getByRole('navigation', { name: 'Puzzle controls' });
		await tools.getByRole('button', { name: 'Solution' }).click();
		await expect(page.getByText('Solution shown')).toBeVisible();
		await expect(page.locator('.score .change').filter({ visible: true })).toHaveText(/^−\d+$/);
		await expect(page.getByRole('list', { name: 'Latest puzzles' })).toContainText('Failed');
		await expect(tools).toHaveCount(0);
		await expect(page.getByRole('link', { name: 'Analyse' })).toHaveAttribute(
			'href',
			new RegExp(`^/puzzles/analysis\\?fen=.+&moves=${puzzle.moves.join('%2C')}&`)
		);
	});

	test('warns that a hint counts as a miss, then takes it and fails the puzzle', async ({
		page
	}) => {
		await page.goto(SOLVE);
		const puzzle = await dealt(page);
		// The first ask only says what a hint costs, and leaves the rating as it is.
		await page.getByRole('button', { name: 'Hint' }).click();
		await expect(page.getByText('A hint counts as a miss.')).toBeVisible();
		await page.waitForTimeout(500);
		await expect(rating(page)).toHaveText('1500');
		await page.getByRole('button', { name: 'Hint' }).click();
		await expect(
			page.getByText(/^Move your (pawn|knight|bishop|rook|queen|king)\.$/)
		).toBeVisible();
		await page.getByRole('button', { name: 'Hint' }).click();
		await expect(page.getByText(/^Play \S+\.$/)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Hint' })).toBeDisabled();
		await expect.poll(async () => Number(await rating(page).textContent())).toBeLessThan(1500);
		await drag(page, puzzle.moves[1]!);
		await expect(stage(page)).not.toHaveAttribute('data-ready', 'true');
	});

	test('resumes the puzzle on the board after a reload', async ({ page }) => {
		await page.goto(SOLVE);
		const puzzle = await dealt(page);
		await page.reload();
		expect((await dealt(page)).id).toBe(puzzle.id);
	});

	test('shows each puzzle in place, then plays only the set-up move', async ({ page }) => {
		await filmBoard(page);
		await page.goto(SOLVE);
		const first = await dealt(page);
		const setUp = piecesOf(first.fen, first.moves.slice(0, 1));
		expectShownInPlace(await filmUntilStill(page, setUp), first, '');

		await page.reload();
		await dealt(page);
		await page.waitForTimeout(500);
		const resumed = await frames(page);
		expect(resumed.filter((f) => f.pieces !== '').map((f) => f.pieces)).toEqual(
			resumed.filter((f) => f.pieces !== '').map(() => setUp)
		);
		expect(Math.max(...resumed.map((f) => f.moving))).toBe(0);

		await page.getByRole('button', { name: 'Solution' }).click();
		await expect(page.getByText('Solution shown')).toBeVisible();
		// The solution plays out on the board a moment after the screen says so.
		const solved = piecesOf(first.fen, first.moves);
		await filmUntilStill(page, solved);
		await page.getByRole('button', { name: 'Next puzzle' }).click();
		const next = await dealt(page);
		expectShownInPlace(
			await filmUntilStill(page, piecesOf(next.fen, next.moves.slice(0, 1))),
			next,
			solved
		);
	});

	test('trains the theme picked on the hub, and keeps it picked', async ({ page }) => {
		await page.goto('/puzzles');
		const themes = page.getByRole('radiogroup', { name: 'Theme' });
		await expect(themes.getByRole('radio', { name: 'Healthy mix' })).toBeChecked();
		await themes.getByRole('radio', { name: 'Fork' }).click();
		await page.getByRole('link', { name: 'Solve puzzles' }).click();
		await expect(page).toHaveURL(/\/puzzles\/solve\?theme=fork(&puzzle=\w+)?$/);
		await expect(page).toHaveTitle(/^Fork · Puzzles/);
		const fork = await dealt(page);
		expect(fork.themes).toContain('fork');

		await page.goto('/puzzles');
		await expect(themes.getByRole('radio', { name: 'Fork' })).toBeChecked();
		await expect(page.getByRole('link', { name: 'Continue puzzle' })).toBeVisible();

		// Another theme leaves the open puzzle and deals one of its own.
		await themes.getByRole('radio', { name: 'Pin' }).click();
		await page.getByRole('link', { name: 'Solve puzzles' }).click();
		const pin = await dealt(page);
		expect(pin.themes).toContain('pin');
		expect(pin.id).not.toBe(fork.id);
		await page.goto('/puzzles');
		await expect(themes.getByRole('radio', { name: 'Pin' })).toBeChecked();
	});

	test('leaves the hub to resume the puzzle left unfinished', async ({ page }) => {
		await page.goto(SOLVE);
		const puzzle = await dealt(page);
		await page.goto('/puzzles');
		await page.getByRole('link', { name: 'Continue puzzle' }).click();
		expect((await dealt(page)).id).toBe(puzzle.id);
	});
});

test.describe('puzzles on a phone', () => {
	test.skip(({ isMobile }) => !isMobile, 'the edge-to-edge board is for phones');
	test.use({ serviceWorkers: 'block' });

	test('spans the board across the screen, with nothing to scroll', async ({ page }) => {
		await page.goto(SOLVE);
		await dealt(page);
		const box = (await page.locator('cg-board').boundingBox())!;
		const width = page.viewportSize()!.width;
		expect(box.x).toBeLessThan(5);
		expect(width - box.x - box.width).toBeLessThan(5);
		const overflow = await page.evaluate(() => [
			document.documentElement.scrollHeight - innerHeight,
			document.documentElement.scrollWidth - innerWidth
		]);
		expect(overflow).toEqual([0, 0]);
		// Solving takes the whole screen: no tab bar, and the controls end on it.
		await expect(
			page.getByRole('navigation', { name: 'Main' }).filter({ visible: true })
		).toHaveCount(0);
		const controls = (await page
			.getByRole('navigation', { name: 'Puzzle controls' })
			.boundingBox())!;
		expect(controls.y + controls.height).toBeLessThanOrEqual(page.viewportSize()!.height + 0.5);
	});
});

test('deals puzzles offline from the shards fetched before', async ({ page, context }) => {
	await page.goto('/');
	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
			timeout: 30_000
		})
		.toBe(true);
	await page.goto(SOLVE);
	const first = await dealt(page);
	await page.getByRole('button', { name: 'Solution' }).click();
	await expect(page.getByText('Solution shown')).toBeVisible();
	// The store writes a moment after the screen shows the solution.
	await expect.poll(() => storedDone(page, first.id)).toBe(true);

	await context.setOffline(true);
	await page.reload();
	// The reload shows the puzzle the address names, finished; the next one comes from the shards.
	await page.getByRole('button', { name: 'Next puzzle' }).click();
	const next = await dealt(page);
	expect(next.id).not.toBe(first.id);
});

test.describe('on a desktop', () => {
	test.skip(({ isMobile }) => isMobile, 'a phone spans the board across the screen anyway');

	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 1024, height: 1366 }
	])
		test(`the board keeps its size and place from a game, at ${viewport.width}×${viewport.height}`, async ({
			page
		}) => {
			await page.setViewportSize(viewport);
			await page.goto('/play');
			await page.getByRole('radio', { name: /^Pip\b/ }).click();
			const choose = page.getByRole('button', { name: 'Choose' });
			if (await choose.isVisible()) await choose.click();
			await page.getByRole('button', { name: 'Play Pip' }).click();
			await expect(page.locator('cg-board')).toBeVisible();
			const game = (await page.locator('cg-board').boundingBox())!;

			await page.goto(SOLVE);
			await dealt(page);
			const puzzle = (await page.locator('cg-board').boundingBox())!;
			for (const key of ['x', 'y', 'width', 'height'] as const)
				expect(puzzle[key], key).toBeCloseTo(game[key], 0);
			await expect(page.getByText('Puzzle', { exact: true })).toBeVisible();
			// A puzzle starts mid-game: what was taken before it says nothing about it.
			await expect(page.getByLabel('Captured pieces')).toHaveCount(0);
		});
});

test.describe('the puzzle rating', () => {
	test.use({ serviceWorkers: 'block' });

	test('shows at its value on the way in, counting only a change it saw', async ({ page }) => {
		// Every rating shown, on every frame from each page load on.
		await page.addInitScript(() => {
			const seen: string[] = [];
			(window as unknown as { ratings: string[] }).ratings = seen;
			const look = () => {
				for (const el of document.querySelectorAll('.score .rating')) {
					const text = el.textContent?.trim();
					if (text && seen.at(-1) !== text) seen.push(text);
				}
				requestAnimationFrame(look);
			};
			requestAnimationFrame(look);
		});
		const seen = () =>
			page.evaluate(() => {
				const all = (window as unknown as { ratings: string[] }).ratings;
				return all.splice(0, all.length);
			});

		await page.goto(SOLVE);
		await dealt(page);
		await page.getByRole('button', { name: 'Solution' }).click();
		await expect(page.locator('.score .change').filter({ visible: true })).toHaveText(/^−\d+$/);
		await page.waitForTimeout(800);
		const after = (await rating(page).textContent())!.trim();
		// The loss counts down from the rating before it.
		expect((await seen()).length).toBeGreaterThan(2);

		await page.goto('/puzzles');
		await expect(rating(page)).toHaveText(after);
		await page.waitForTimeout(800);
		expect(await seen()).toEqual([after]);

		await page.getByRole('link', { name: 'Solve puzzles' }).click();
		await dealt(page);
		await page.waitForTimeout(800);
		expect(await seen()).toEqual([after]);

		await page.reload();
		await dealt(page);
		await page.waitForTimeout(800);
		expect(await seen()).toEqual([after]);
	});
});

test.describe('analysing a puzzle', () => {
	test.use({ serviceWorkers: 'block' });

	test('opens over the puzzle, and Back returns to it as it was left', async ({
		page,
		isMobile
	}) => {
		await page.goto(SOLVE);
		const puzzle = await dealt(page);
		await page.getByRole('button', { name: 'Solution' }).click();
		await expect(page.getByText('Solution shown')).toBeVisible();
		await page.getByRole('link', { name: 'Analyse' }).click();
		await expect(page).toHaveURL(/\/puzzles\/analysis\?/);
		await expect(page.locator('cg-board')).toBeVisible();
		// Pushed over the puzzle: a Back of its own, and no tab bar.
		await expect(
			page.getByRole('navigation', { name: 'Main' }).filter({ visible: true })
		).toHaveCount(isMobile ? 0 : 1);
		if (isMobile) await page.locator('.navbar').getByRole('button', { name: 'Back' }).click();
		else await page.goBack();
		await expect(page).toHaveURL(new RegExp(`/puzzles/solve\\?puzzle=${puzzle.id}$`));
		await expect(stage(page)).toHaveAttribute('data-puzzle', puzzle.id);
		await expect(page.getByRole('button', { name: 'Next puzzle' })).toBeVisible();
		await expect(page.getByText('Puzzle complete')).toBeVisible();
	});
});
