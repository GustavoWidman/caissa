import { readdirSync, readFileSync } from 'node:fs';
import {
	expect,
	test,
	type Browser,
	type BrowserContext,
	type BrowserContextOptions,
	type Page
} from '@playwright/test';
import { Chess } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';
import { makeUci, parseUci } from 'chessops/util';

/**
 * What the end-to-end tests do in the app the way a person does: reach a screen, set up a
 * player, start a game, move on the board, solve a puzzle. The app's URLs live here and only
 * here, so a screen that moves is one change in `SCREENS`.
 */

/** Where each screen lives. */
export const SCREENS = {
	home: '/',
	play: '/play',
	friend: '/friend',
	puzzles: '/puzzles',
	solve: '/puzzles/solve',
	analysis: '/analysis',
	games: '/games',
	more: '/more',
	profile: '/more/profile',
	appearance: '/more/appearance',
	gameplay: '/more/gameplay',
	assists: '/more/assists',
	data: '/more/data',
	about: '/more/about',
	account: '/account',
	/** Link this device: a link or key from another device. */
	link: '/account/link',
	/** Link another device: this device's key and code. */
	code: '/account/code'
} as const;

export type Screen = keyof typeof SCREENS;

/** Opens a screen, with `query` after its path. */
export async function open(page: Page, screen: Screen, query?: Record<string, string>) {
	const search = query ? `?${new URLSearchParams(query)}` : '';
	await page.goto(SCREENS[screen] + search);
}

/** Opens a saved game, or a game in play, by its id. */
export const openGame = (page: Page, id: string) => page.goto(`/play/${id}`);

/** Waits for the move between screens to end: the screen in place, nothing sliding. */
export const settled = (page: Page) =>
	expect(page.locator('html')).not.toHaveAttribute('data-navigation');

/** Waits for the app's service worker to take control of the page. */
export const controlled = (page: Page) =>
	expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
			timeout: 30_000
		})
		.toBe(true);

/** Loads the app and waits for its service worker to take control, as a second visit finds it. */
export async function installed(page: Page) {
	await open(page, 'home');
	await controlled(page);
}

/**
 * The phone as the installed home screen app, on an iPhone 16 Pro: a 402x812 page under an
 * opaque status bar, with the home indicator's 34 px below, and `navigator.standalone` set, as
 * iOS sets it for a home screen app.
 */
export async function homeScreenApp(page: Page) {
	await page.setViewportSize({ width: 402, height: 812 });
	await page.addInitScript(() => {
		Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true });
	});
}

/** A point on the page, in CSS pixels from its top left corner. */
export interface Point {
	readonly x: number;
	readonly y: number;
}

/**
 * A finger put down on the first point, moved through the others at an even pace over `ms`, a
 * move each frame, and lifted, unless `lift` is false. The touch events go to what lies under
 * the first point, as a touch screen sends them. Playwright's touch screen only taps.
 */
export async function swipe(
	page: Page,
	points: readonly Point[],
	{ ms = 250, lift = true }: { ms?: number; lift?: boolean } = {}
) {
	await page.evaluate(
		([points, ms, lift]) =>
			new Promise<void>((done) => {
				const [first] = points;
				const target = document.elementFromPoint(first!.x, first!.y) ?? document.body;
				(window as unknown as { finger: Element }).finger = target;
				const touch = ({ x, y }: { x: number; y: number }) => ({
					identifier: 1,
					target,
					clientX: x,
					clientY: y,
					pageX: x + scrollX,
					pageY: y + scrollY,
					screenX: x,
					screenY: y
				});
				const send = (type: string, at: { x: number; y: number }, down: boolean) => {
					const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
					const touches = down ? [touch(at)] : [];
					Object.defineProperties(event, {
						touches: { value: touches },
						targetTouches: { value: touches },
						changedTouches: { value: [touch(at)] }
					});
					target.dispatchEvent(event);
				};
				// Where the finger is a share `f` of the way along the path.
				const lengths = points
					.slice(1)
					.map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
				const total = lengths.reduce((a, b) => a + b, 0);
				const at = (f: number) => {
					let left = f * total;
					for (let i = 0; i < lengths.length; i++) {
						const [a, b, length] = [points[i]!, points[i + 1]!, lengths[i]!];
						if (left <= length || i === lengths.length - 1) {
							const t = length ? Math.min(1, left / length) : 1;
							return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
						}
						left -= length;
					}
					return first!;
				};
				send('touchstart', first!, true);
				const start = performance.now();
				const step = () => {
					const f = ms ? Math.min(1, (performance.now() - start) / ms) : 1;
					send('touchmove', at(f), true);
					if (f < 1) return requestAnimationFrame(step);
					if (lift) send('touchend', at(1), false);
					done();
				};
				requestAnimationFrame(step);
			}),
		[points, ms, lift] as const
	);
}

/** Lifts the finger a `swipe` left down at `point`. */
export const lift = (page: Page, point: Point) =>
	page.evaluate(({ x, y }) => {
		const target = (window as unknown as { finger: Element }).finger;
		const event = new Event('touchend', { bubbles: true, cancelable: true, composed: true });
		const touch = { identifier: 1, target, clientX: x, clientY: y, pageX: x, pageY: y };
		Object.defineProperties(event, {
			touches: { value: [] },
			targetTouches: { value: [] },
			changedTouches: { value: [touch] }
		});
		target.dispatchEvent(event);
	}, point);

/**
 * From now on, until `mend` runs, each engine that starts finds no memory for its WebAssembly, as
 * on a phone whose memory Maia and the other engines took. Only with the service worker blocked,
 * so that an engine's requests reach the route.
 */
export async function starveEngines(context: BrowserContext) {
	const script = readFileSync('static/engine/stockfish-19-lite-single.js', 'utf8');
	const outOfMemory = `WebAssembly.instantiate = WebAssembly.instantiateStreaming = () =>
		Promise.reject(new RangeError('Out of memory'));\n`;
	let starved = true;
	await context.route('**/engine/stockfish-19-lite-single.js', (route) =>
		starved
			? route.fulfill({ contentType: 'text/javascript', body: outOfMemory + script })
			: route.fallback()
	);
	return { mend: () => (starved = false) };
}

/** Another device of the player's: a fresh browser context with this project's device. */
export async function newDevice(
	browser: Browser,
	options: BrowserContextOptions = {}
): Promise<Page> {
	const { defaultBrowserType: _, ...use } = test.info().project.use as Record<string, unknown>;
	const context = await browser.newContext({ ...use, ...options });
	return context.newPage();
}

/** Sets the player's name in More › Profile. */
export async function setName(page: Page, name: string) {
	await open(page, 'profile');
	const input = page.getByLabel('Your name');
	await input.fill(name);
	await input.press('Tab');
	await expect(input).toHaveValue(name);
}

/** Someone else on a device of their own, by name. */
export async function person(
	browser: Browser,
	name: string,
	options: BrowserContextOptions = {}
): Promise<Page> {
	const page = await newDevice(browser, options);
	await setName(page, name);
	return page;
}

/** One game against Bram, finished, whose id is `REVIEW_GAME_ID`. */
export const REVIEW_GAME = 'tests/fixtures/review-game.json';
export const REVIEW_GAME_ID = 'e2e-review-game';

/** Imports the one game in `file` from More › Data. */
export async function importGame(page: Page, file = REVIEW_GAME) {
	await open(page, 'data');
	await page.locator('input[type=file]').setInputFiles(file);
	await expect(page.getByText('Imported 1 game.')).toBeVisible();
}

/** Puts the review game's finished analysis in the store, so its review waits for no engine. */
export async function storeAnalysis(page: Page) {
	const analysis = JSON.parse(readFileSync('tests/fixtures/review-game-analysis.json', 'utf8'));
	await page.evaluate(
		(analysis) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('caissa');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const tx = open.result.transaction('analyses', 'readwrite');
					tx.objectStore('analyses').put(analysis);
					tx.oncomplete = () => resolve();
					tx.onerror = () => reject(tx.error);
				};
			}),
		analysis
	);
}

/** Opens the review of a saved game, on its summary or, with `moves`, move by move. */
export const openReview = (page: Page, id = REVIEW_GAME_ID, step?: 'moves') =>
	page.goto(`/review/${id}${step ? `?step=${step}` : ''}`);

/** The options a new game is set up with; each left out keeps what the setup shows. */
export interface GameOptions {
	readonly colour?: 'White' | 'Random' | 'Black';
	/** A time control as the Time choice names it, such as `None` or `5 min`. */
	readonly time?: string;
	readonly preset?: 'Challenge' | 'Friendly' | 'Custom';
}

async function setUp(page: Page, { colour, time, preset }: GameOptions) {
	if (colour) await page.getByRole('radio', { name: colour, exact: true }).click();
	if (time)
		await page
			.getByRole('radiogroup', { name: 'Time' })
			.getByRole('radio', { name: time, exact: true })
			.click();
	if (preset) await page.getByRole('radio', { name: preset }).click();
}

/**
 * Waits for a game that just started: its own URL, its board in place. The game screen's code,
 * some 35 modules, loads as the game starts, which a busy machine can stretch past 5 s.
 */
async function arrived(page: Page) {
	await expect(page).toHaveURL(/\/play\/[^/?]+$/, { timeout: 15_000 });
	await expect(page.locator('cg-board')).toBeVisible();
	await settled(page);
}

/** A bot as the setup's grid names it: its name, then its rating. */
export const botTile = (page: Page, bot: string) =>
	page.getByRole('radio', { name: new RegExp(`^${bot}\\b`) });

/** Starts a game against a bot from Play, picking it on the grid and setting the options. */
export async function startBotGame(page: Page, bot = 'Pip', options: GameOptions = {}) {
	await open(page, 'play');
	await botTile(page, bot).click();
	await expect(botTile(page, bot)).toHaveAttribute('aria-checked', 'true');
	// A phone opens the options with Choose; a wider screen shows them beside the bots.
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) {
		await choose.click();
		await settled(page);
	}
	await setUp(page, options);
	await page.getByRole('button', { name: `Play ${bot}` }).click();
	await arrived(page);
}

/** Starts a game against a friend on this device, from Play. */
export async function startLocalGame(page: Page, options: GameOptions = {}) {
	await open(page, 'play');
	await page.getByRole('button', { name: /^A friend on this device/ }).click();
	await expect(page).toHaveURL(/[?&]opponent=friend\b/);
	await settled(page);
	await setUp(page, options);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await arrived(page);
}

/** Opens a room for a friend online and waits for it to be ready to share. */
export async function openRoom(page: Page) {
	await open(page, 'friend');
	await expect(page).toHaveURL(/\/p\/[\w-]+$/);
	await expect(page.getByText('Send your friend the link below.')).toBeVisible();
}

/** The link the host of the open room would send, read from the host's own store of rooms. */
export async function inviteOf(page: Page): Promise<string> {
	const room = new URL(page.url()).pathname.split('/').at(-1)!;
	const { key } = (await stored<{ key: string }>(page, 'rooms', room))!;
	return `/p/${room}#${key}`;
}

/** Ana opens a room, Bo takes its link, and both press Ready: both on the game screen. */
export async function seatFriends(
	browser: Browser,
	options: BrowserContextOptions = {}
): Promise<[ana: Page, bo: Page]> {
	const ana = await person(browser, 'Ana', options);
	const bo = await person(browser, 'Bo', options);
	await openRoom(ana);
	await bo.goto(await inviteOf(ana));
	await expect(bo.getByRole('heading', { name: 'Game with Ana' })).toBeVisible();
	await ana.getByRole('button', { name: 'Ready' }).click();
	await bo.getByRole('button', { name: 'Ready' }).click();
	for (const page of [ana, bo]) {
		await expect(page.locator('cg-board')).toBeVisible();
		// The lobby has stepped into the game, which takes moves from here.
		await settled(page);
	}
	return [ana, bo];
}

/** Clicks a button of the screen's tools, opening Options or More first where it is kept there. */
export async function clickTool(page: Page, name: string) {
	const tool = page.getByRole('button', { name, exact: true });
	const more = page
		.getByRole('button', { name: 'Options', exact: true })
		.or(page.getByRole('button', { name: 'More', exact: true }));
	await expect(tool.or(more).filter({ visible: true }).first()).toBeVisible();
	if (!(await tool.isVisible())) await more.click();
	await tool.click();
}

/** The moves of the game on the board, in its move list. */
export const moves = (page: Page) => page.locator('.move-list button.move');

/** Where the board is on screen, and which way up. */
interface Board {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly black: boolean;
}

/**
 * The board once the screen is in place and the board holds still from one frame to the next:
 * a press while a screen or the board still slides would land somewhere else. One round trip,
 * so a press follows what it waited for at once.
 */
function boardOf(page: Page): Promise<Board> {
	return page.locator('cg-board').evaluate(
		(board) =>
			new Promise<Board>((done) => {
				let last = '';
				let frames = 0;
				const look = () => {
					const { x, y, width } = board.getBoundingClientRect();
					const now = JSON.stringify({ x, y, width });
					const sliding = document.documentElement.hasAttribute('data-navigation');
					if ((!sliding && now === last) || ++frames > 120)
						done({ x, y, width, black: !!board.closest('.orientation-black') });
					else requestAnimationFrame(look);
					last = now;
				};
				look();
			})
	);
}

/** The middle of a square on a board, whichever way up it is. */
function pointOn({ x: left, y: top, width, black }: Board, square: string) {
	const size = width / 8;
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	const [x, y] = black ? [7 - file, rank] : [file, 7 - rank];
	return { x: left + (x + 0.5) * size, y: top + (y + 0.5) * size };
}

/** The middle of a square on the board, once the board holds still. */
export const squareAt = async (page: Page, square: string) => pointOn(await boardOf(page), square);

/** Drags a piece through a move, as a hand does, and picks the promotion piece it names. */
export async function drag(page: Page, uci: string) {
	const board = await boardOf(page);
	const a = pointOn(board, uci.slice(0, 2));
	const b = pointOn(board, uci.slice(2, 4));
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

/** Clicks the squares of a move, one then the other. */
export async function clickMove(page: Page, uci: string) {
	const board = await boardOf(page);
	for (const square of [uci.slice(0, 2), uci.slice(2, 4)]) {
		const at = pointOn(board, square);
		await page.mouse.click(at.x, at.y);
	}
}

/** Plays a move and waits for the move list to show it. */
export async function play(page: Page, uci: string) {
	const before = await moves(page).count();
	await drag(page, uci);
	await expect(moves(page)).toHaveCount(before + 1);
}

/** Resigns from the game screen and confirms it. */
export async function resign(page: Page) {
	await clickTool(page, 'Resign');
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
}

/** Waits for the bot to answer: the move list grows past `after` moves. */
export async function botReplies(page: Page, after: number) {
	await expect
		.poll(() => moves(page).count(), { timeout: 15_000 })
		.toBeGreaterThanOrEqual(after + 1);
}

/** Plays the first move of `plan` from `from` on that the board takes; resolves to the index after it. */
export async function playFromPlan(page: Page, plan: readonly string[], from: number) {
	const before = await moves(page).count();
	for (let i = from; i < plan.length; i++) {
		await drag(page, plan[i]!);
		const moved = await expect
			.poll(() => moves(page).count(), { timeout: 1_000 })
			.toBeGreaterThan(before)
			.then(() => true)
			.catch(() => false);
		if (moved) return i + 1;
	}
	throw new Error('no move in the plan was legal');
}

/** Quiet moves for White, tried in turn, so a game goes on for long without a quick loss. */
const QUIET = ['e2e3', 'g1f3', 'b1c3', 'c3b1', 'a1b1', 'b1a1', 'h1g1', 'g1h1', 'a2a3', 'h2h3'];

/** Every legal move in the game's position, read from its move list, that allows no mate in one. */
export async function safeMoves(page: Page): Promise<string[]> {
	const pos = Chess.default();
	for (const san of await moves(page).allTextContents()) pos.play(parseSan(pos, san.trim())!);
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

/** Plays `count` moves as White, each answered by the bot: the first quiet one that is legal, or any. */
export async function playQuietly(page: Page, count: number) {
	const queue = [...QUIET];
	for (let i = 0; i < count; i++) {
		const legal = await safeMoves(page);
		const quiet = queue.findIndex((uci) => legal.includes(uci));
		const uci = quiet >= 0 ? queue.splice(quiet, 1)[0]! : legal[0]!;
		if (quiet >= 0) queue.push(uci);
		const before = await moves(page).count();
		await drag(page, uci);
		await expect.poll(() => moves(page).count()).toBe(before + 1);
		await botReplies(page, before + 1);
	}
}

/** Opens the Load sheet of the analysis board, which a phone keeps behind More, and loads. */
export async function loadPosition(page: Page, pgnOrFen: string) {
	await open(page, 'analysis');
	await clickTool(page, 'Load');
	const sheet = page.getByRole('dialog', { name: 'Load a position' });
	await sheet.getByLabel('PGN or FEN').fill(pgnOrFen);
	await sheet.getByRole('button', { name: 'Load', exact: true }).click();
	// The sheet has finished sliding away.
	await expect(page.locator('dialog[open]')).toHaveCount(0);
}

/** A record of the app's store, read straight from IndexedDB, or undefined without it. */
export function stored<T = Record<string, unknown>>(
	page: Page,
	table: string,
	key: string
): Promise<T | undefined> {
	return page.evaluate(
		([table, key]) =>
			new Promise<T | undefined>((done) => {
				const open = indexedDB.open('caissa');
				open.onerror = () => done(undefined);
				open.onsuccess = () => {
					const get = open.result.transaction(table).objectStore(table).get(key);
					get.onsuccess = () => {
						done(get.result);
						open.result.close();
					};
					get.onerror = () => done(undefined);
				};
			}),
		[table, key] as const
	);
}

/** Every record of a table of the app's store. */
export function storedAll<T>(page: Page, table: string): Promise<T[]> {
	return page.evaluate(
		(table) =>
			new Promise<T[]>((done) => {
				const open = indexedDB.open('caissa');
				open.onsuccess = () => {
					const all = open.result.transaction(table).objectStore(table).getAll();
					all.onsuccess = () => {
						done(all.result);
						open.result.close();
					};
				};
			}),
		table
	);
}

/** A field of the settings record, once its write has committed. */
export const storedSetting = async (page: Page, field: string): Promise<unknown> =>
	(await stored(page, 'settings', 'settings'))?.[field];

/** A shipped puzzle: the position, the moves from the opponent's set-up move on, its themes. */
export interface Puzzle {
	readonly id: string;
	readonly fen: string;
	readonly moves: string[];
	readonly themes: string[];
}

const shipped = new Map<string, Puzzle>();

/** A shipped puzzle by id, read from the shards the build serves. */
function puzzleById(id: string): Puzzle | undefined {
	if (!shipped.size) {
		const themes: string[] = JSON.parse(
			readFileSync('src/lib/puzzles/catalog.json', 'utf8')
		).themes;
		for (const file of readdirSync('static/lichess-puzzles').filter((f) => f.endsWith('.json'))) {
			const { puzzles } = JSON.parse(readFileSync(`static/lichess-puzzles/${file}`, 'utf8')) as {
				puzzles: [string, string, string, number, number, number[]][];
			};
			for (const [id, fen, line, , , tags] of puzzles)
				shipped.set(id, { id, fen, moves: line.split(' '), themes: tags.map((i) => themes[i]!) });
		}
	}
	return shipped.get(id);
}

/** The puzzle stage, which says the puzzle's id and whether it waits for the player's move. */
export const puzzleStage = (page: Page) => page.locator('[data-puzzle][data-ready]');

/** Opens the puzzle solver, on a theme or the mix. */
export const openSolver = (page: Page, theme?: string) =>
	open(page, 'solve', theme ? { theme } : undefined);

/** The puzzle on the board, once it waits for the player's move. */
export async function dealt(page: Page): Promise<Puzzle> {
	await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
	const id = (await puzzleStage(page).getAttribute('data-puzzle'))!;
	const puzzle = puzzleById(id);
	expect(puzzle, `puzzle ${id} is shipped`).toBeDefined();
	return puzzle!;
}

/**
 * A legal move off the solution that does not mate, from the position the player faces. A
 * promotion is passed over, and so is castling, which chessops writes as the king taking its rook.
 */
export function wrongMove(fen: string, moves: readonly string[]): string {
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
