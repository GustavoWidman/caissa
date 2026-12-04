import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { Chess } from 'chessops/chess';
import { parseFen } from 'chessops/fen';
import { makeUci, parseUci } from 'chessops/util';

/**
 * Every board screen holds its layout still: from one state to the next the board, the player
 * bars, the message area and the controls keep the same box, and on a phone nothing scrolls.
 *
 * With `BOARD_LAYOUT_OUT=<dir>` set, each test writes every box it measured to
 * `<dir>/<project>-<screen>-<width>x<height>.json`.
 */

/** Where the puzzles are solved. */
const PUZZLE_PATH = '/puzzles/solve';

const REGIONS = [
	'top',
	'opponent',
	'board',
	'own',
	'strip',
	'message',
	'controls',
	'side'
] as const;
type Region = (typeof REGIONS)[number];

/** The `data-board-screen` of each screen's root. */
type Root = 'game' | 'review' | 'puzzle' | 'analysis';

/** States compared with each other, the first of which shows at least `shows`. */
interface Group {
	readonly states: readonly string[];
	readonly shows: readonly Region[];
}

interface Screen {
	/** What the test names the screen. */
	readonly title: string;
	readonly root: Root;
	/** Its states, in the order the test reaches them. */
	readonly states: readonly string[];
	/** On a phone, how the states split into groups; all in one by default. */
	readonly phone?: readonly Group[];
	/** On a wider screen, how the states split into groups; all in one by default. */
	readonly desktop?: readonly Group[];
}

/** What every board screen shows, with the side card on a desktop. */
const SHOWN: readonly Region[] = ['board', 'message', 'controls'];
const SHOWN_ON_DESKTOP: readonly Region[] = [...SHOWN, 'side'];

const SCREENS = {
	bot: {
		title: 'a bot game',
		root: 'game',
		states: ['start', 'silent', 'coach speaking', 'premoves queued', 'game over']
	},
	'friend-local': {
		title: 'a game against a friend on this device',
		root: 'game',
		states: ['start', 'after a few moves', 'game over']
	},
	'friend-online': {
		title: 'a game against a friend online',
		root: 'game',
		states: ['start', 'draw offered', 'game over']
	},
	review: {
		title: 'a review',
		root: 'review',
		states: ['summary while analysing', 'summary', 'first move', 'mistake', 'retry'],
		// On a phone the summary has no board.
		phone: [
			{ states: ['summary while analysing', 'summary'], shows: ['controls'] },
			{ states: ['first move', 'mistake', 'retry'], shows: SHOWN }
		],
		// On a wider screen the summary fills the card, which has a message area move by move.
		desktop: [
			{
				states: ['summary while analysing', 'summary', 'first move', 'mistake', 'retry'],
				shows: ['board', 'controls', 'side']
			},
			{ states: ['first move', 'mistake', 'retry'], shows: SHOWN_ON_DESKTOP }
		]
	},
	puzzles: {
		title: 'the puzzles',
		root: 'puzzle',
		states: ['start', 'wrong move', 'solved']
	},
	analysis: {
		title: 'the analysis board',
		root: 'analysis',
		states: ['engine on', 'engine off', 'after a few moves']
	}
} satisfies Record<string, Screen>;

type ScreenId = keyof typeof SCREENS;

const PHONES = [
	{ width: 390, height: 844 },
	{ width: 375, height: 667 }
];
const DESKTOPS = [
	{ width: 1440, height: 900 },
	{ width: 1024, height: 768 },
	{ width: 900, height: 800 }
];

/** The element of a region inside a screen's root. */
function regionSelector(root: Root, region: Region): string {
	return `[data-board-screen="${root}"] [data-region="${region}"]`;
}

interface Box {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

interface Measurement {
	/** Each region shown, in page coordinates. */
	readonly regions: Partial<Record<Region, Box>>;
	readonly scrollHeight: number;
	readonly innerHeight: number;
	readonly scrollWidth: number;
	readonly innerWidth: number;
}

/** The box of every region the screen shows, and how far the page reaches. */
function measure(page: Page, root: Root): Promise<Measurement> {
	const selectors = Object.fromEntries(REGIONS.map((r) => [r, regionSelector(root, r)]));
	return page.evaluate((selectors) => {
		const round = (n: number) => Math.round(n * 100) / 100;
		const regions: Record<string, Box> = {};
		for (const [region, selector] of Object.entries(selectors)) {
			const el = [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length);
			if (!el) continue;
			const r = el.getBoundingClientRect();
			regions[region] = {
				x: round(r.x + scrollX),
				y: round(r.y + scrollY),
				width: round(r.width),
				height: round(r.height)
			};
		}
		const doc = document.documentElement;
		return {
			regions,
			scrollHeight: doc.scrollHeight,
			innerHeight,
			scrollWidth: doc.scrollWidth,
			innerWidth
		};
	}, selectors);
}

/** The screen measured once it holds still: three readings in a row alike. */
async function still(page: Page, root: Root): Promise<Measurement> {
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	let last = await measure(page, root);
	for (let alike = 0, i = 0; alike < 2 && i < 50; i++) {
		await page.waitForTimeout(100);
		const next = await measure(page, root);
		alike = JSON.stringify(next) === JSON.stringify(last) ? alike + 1 : 0;
		last = next;
	}
	return last;
}

interface Seen extends Measurement {
	readonly state: string;
}

/** What breaks the layout: a region missing, gone or moved by more than 1px, a page that scrolls. */
function problemsOf(seen: readonly Seen[], groups: readonly Group[], phone: boolean): string[] {
	const problems: string[] = [];
	for (const group of groups) {
		const [first, ...rest] = group.states.map((name) => seen.find((s) => s.state === name)!);
		for (const region of group.shows)
			if (!first!.regions[region]) problems.push(`${region}: missing at ${first!.state}`);
		for (const later of rest)
			for (const [region, box] of Object.entries(first!.regions)) {
				const now = later.regions[region as Region];
				if (!now) {
					problems.push(`${region}: gone at ${later.state}`);
					continue;
				}
				const moved = (['x', 'y', 'width', 'height'] as const)
					.filter((key) => Math.abs(now[key] - box[key]) > 1)
					.map((key) => `${key} ${box[key]} → ${now[key]}`);
				if (moved.length) problems.push(`${region}: at ${later.state}, ${moved.join(', ')}`);
			}
	}
	if (phone)
		for (const s of seen) {
			if (s.scrollHeight > s.innerHeight)
				problems.push(`page: scrolls at ${s.state}, ${s.scrollHeight} > ${s.innerHeight}`);
			if (s.scrollWidth > s.innerWidth)
				problems.push(`page: overflows sideways at ${s.state}, ${s.scrollWidth} > ${s.innerWidth}`);
		}
	return problems;
}

/** Measures the screen on `page` in `state`. */
type Look = (page: Page, state: string) => Promise<void>;
type Flow = (look: Look, fixtures: { page: Page; browser: Browser }) => Promise<void>;

/** Waits for the board to hold still and returns its box. */
async function boardBox(page: Page) {
	const board = page.locator('cg-board');
	let last = JSON.stringify(await board.boundingBox());
	for (let i = 0; i < 30; i++) {
		await page.waitForTimeout(50);
		const now = JSON.stringify(await board.boundingBox());
		if (now === last && now !== 'null') break;
		last = now;
	}
	return JSON.parse(last) as Box;
}

async function point(page: Page, square: string) {
	const box = await boardBox(page);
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

const moves = (page: Page) => page.locator('.move-list button.move');

/** Plays a move and waits for the move list to show it. */
async function play(page: Page, uci: string) {
	const before = await moves(page).count();
	await drag(page, uci);
	await expect(moves(page)).toHaveCount(before + 1);
}

/** What the screen says out loud: the coach, the bot, a prompt. */
const said = (page: Page) => page.locator('[aria-live="polite"]:visible').filter({ hasText: /\S/ });

/** Opens the game menu where it hides behind More, on a phone. */
async function menu(page: Page) {
	const more = page.getByRole('button', { name: 'More' });
	if (await more.isVisible()) await more.click();
}

/** Resigns and closes the result card. */
async function resign(page: Page, result: string | RegExp) {
	await menu(page);
	await page.getByRole('button', { name: 'Resign' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
	await closeResult(page, result);
}

async function closeResult(page: Page, result: string | RegExp) {
	const card = page.getByRole('dialog', { name: result });
	await expect(card).toBeVisible({ timeout: 10_000 });
	await card.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Starts a game from the setup screen against `opponent`, with no clock, as White. */
async function startGame(page: Page, opponent: RegExp, start: string, preset?: string) {
	await page.goto('/play');
	// A bot is picked from the grid, and a friend on this device opens its options at once.
	await page
		.getByRole('radio', { name: opponent })
		.or(page.getByRole('button', { name: opponent }))
		.click();
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: 'White', exact: true }).click();
	await page
		.getByRole('radiogroup', { name: 'Time' })
		.getByRole('radio', { name: 'None', exact: true })
		.click();
	if (preset) await page.getByRole('radio', { name: preset }).click();
	await page.getByRole('button', { name: start, exact: true }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('cg-board')).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
}

const botGame: Flow = async (look, { page }) => {
	// The bot's engine loads only while `held` is unset, so it can be kept thinking.
	let held: Promise<void> | null = null;
	await page.route('**/engine/**', async (route) => {
		if (held) await held;
		await route.continue();
	});
	await startGame(page, /^Pip\b/, 'Play Pip', 'Friendly');
	await expect(said(page)).not.toHaveCount(0);
	await look(page, 'start');

	await expect(said(page)).toHaveCount(0, { timeout: 10_000 });
	await look(page, 'silent');

	await page.getByRole('button', { name: 'Hint' }).click();
	await expect(said(page)).not.toHaveCount(0, { timeout: 30_000 });
	await look(page, 'coach speaking');

	let release!: () => void;
	held = new Promise((done) => (release = done));
	await play(page, 'e2e4');
	const premoves = page.locator('square.premove:visible');
	await drag(page, 'g1f3');
	await expect(premoves).toHaveCount(2);
	await drag(page, 'b1c3');
	await expect(premoves).toHaveCount(4);
	await look(page, 'premoves queued');
	release();
	await expect(premoves).toHaveCount(0, { timeout: 20_000 });

	await resign(page, 'Pip won');
	await look(page, 'game over');
};

const friendLocal: Flow = async (look, { page }) => {
	await startGame(page, /^A friend on this device/, 'Start');
	await look(page, 'start');
	for (const uci of ['e2e4', 'e7e5', 'g1f3', 'b8c6']) await play(page, uci);
	await look(page, 'after a few moves');
	await resign(page, /won/);
	await look(page, 'game over');
};

/** A second person on their own device, the size of this test's screen. */
async function person(browser: Browser, page: Page, name: string): Promise<Page> {
	const { defaultBrowserType: _, ...use } = test.info().project.use as Record<string, unknown>;
	const context = await browser.newContext({
		...use,
		viewport: page.viewportSize(),
		serviceWorkers: 'block'
	});
	const other = await context.newPage();
	await other.goto('/more/profile');
	const input = other.getByLabel('Your name');
	await input.fill(name);
	await input.press('Tab');
	await expect(input).toHaveValue(name);
	return other;
}

/** The link the host would send, read from the host's own store of rooms. */
async function inviteOf(page: Page): Promise<string> {
	const room = new URL(page.url()).pathname.split('/').at(-1)!;
	const key = await page.evaluate(
		(room) =>
			new Promise<string>((resolve, reject) => {
				const open = indexedDB.open('caissa');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const get = open.result.transaction('rooms').objectStore('rooms').get(room);
					get.onsuccess = () => resolve(get.result.key);
					get.onerror = () => reject(get.error);
				};
			}),
		room
	);
	return `/p/${room}#${key}`;
}

const friendOnline: Flow = async (look, { page, browser }) => {
	const ana = await person(browser, page, 'Ana');
	const bo = await person(browser, page, 'Bo');
	try {
		await ana.goto('/friend');
		await expect(ana.getByText('Send your friend the link below.')).toBeVisible();
		await bo.goto(await inviteOf(ana));
		await expect(bo.getByRole('heading', { name: 'Game with Ana' })).toBeVisible();
		await ana.getByRole('button', { name: 'Ready' }).click();
		await bo.getByRole('button', { name: 'Ready' }).click();
		for (const p of [ana, bo]) {
			await expect(p.locator('cg-board')).toBeVisible();
			// The lobby has stepped into the game, which takes moves from here.
			await expect(p.locator('html')).not.toHaveAttribute('data-navigation');
		}
		const anaWhite = (await ana.locator('.cg-wrap.orientation-white').count()) > 0;
		const [white, black] = anaWhite ? [ana, bo] : [bo, ana];
		await look(white, 'start');

		for (const [mover, other, uci] of [
			[white, black, 'e2e4'],
			[black, white, 'e7e5']
		] as const) {
			await play(mover, uci);
			await expect(moves(other)).toHaveCount(await moves(mover).count());
		}
		await menu(black);
		await black.getByRole('button', { name: 'Offer draw' }).click();
		await expect(white.getByText(`${anaWhite ? 'Bo' : 'Ana'} offers a draw.`)).toBeVisible();
		await look(white, 'draw offered');

		await white.getByRole('button', { name: 'Accept' }).click();
		await closeResult(white, 'Draw');
		await look(white, 'game over');
	} finally {
		await ana.context().close();
		await bo.context().close();
	}
};

const review: Flow = async (look, { page }) => {
	await page.goto('/more/data');
	await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
	await expect(page.getByText('Imported 1 game.')).toBeVisible();
	await page.goto('/review/e2e-review-game');
	await expect(page.getByRole('status')).toContainText('Analysing');
	await look(page, 'summary while analysing');
	await expect(page.getByRole('status')).toHaveCount(0, { timeout: 240_000 });
	await look(page, 'summary');

	await page.getByRole('button', { name: 'Start review' }).click();
	await look(page, 'first move');
	const coach = said(page).first();
	const first = await coach.innerText();
	await page.getByRole('button', { name: 'Next mistake' }).click();
	await expect(coach).not.toHaveText(first);
	await look(page, 'mistake');

	// The first of the player's own mistakes offers a retry.
	const retry = page.getByRole('button', { name: 'Retry' });
	for (let i = 0; i < 10 && !(await retry.isVisible()); i++) {
		const before = await coach.innerText();
		await page.getByRole('button', { name: 'Next mistake' }).click();
		await expect(coach).not.toHaveText(before);
	}
	await retry.click();
	await expect(page.getByText('Find a better move.')).toBeVisible();
	await look(page, 'retry');
};

/** Every shipped puzzle by id, read from the shards the build serves. */
const solutions = new Map<string, { fen: string; moves: string[] }>();
function solutionOf(id: string) {
	if (!solutions.size)
		for (const file of readdirSync('static/lichess-puzzles').filter((f) => f.endsWith('.json'))) {
			const { puzzles } = JSON.parse(readFileSync(`static/lichess-puzzles/${file}`, 'utf8')) as {
				puzzles: [string, string, string][];
			};
			for (const [id, fen, moves] of puzzles) solutions.set(id, { fen, moves: moves.split(' ') });
		}
	return solutions.get(id)!;
}

const puzzleStage = (page: Page) => page.locator('[data-puzzle][data-ready]');

/** The puzzle on the board, once it waits for the player's move. */
async function dealt(page: Page) {
	await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
	return solutionOf((await puzzleStage(page).getAttribute('data-puzzle'))!);
}

/** A legal move off the solution that neither mates, promotes nor castles. */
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
	throw new Error(`no wrong move in ${fen}`);
}

const puzzles: Flow = async (look, { page }) => {
	await page.goto(PUZZLE_PATH);
	const puzzle = await dealt(page);
	await look(page, 'start');

	await drag(page, wrongMove(puzzle.fen, puzzle.moves));
	await expect(page.getByText('That’s not the move.')).toBeVisible();
	await look(page, 'wrong move');

	await page.getByRole('button', { name: 'Retry' }).click();
	await dealt(page);
	for (let i = 1; i < puzzle.moves.length; i += 2) {
		await drag(page, puzzle.moves[i]!);
		if (i + 2 >= puzzle.moves.length) break;
		await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'false');
		await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true');
	}
	await expect(page.getByText(/^(Solved!|Puzzle complete)$/)).toBeVisible();
	await look(page, 'solved');
};

const analysis: Flow = async (look, { page }) => {
	await page.goto('/analysis');
	const meter = page.getByRole('meter', { name: 'Evaluation' });
	const depth = page.getByText(/^Depth \d+$/);
	await expect(meter).toHaveAttribute('aria-valuetext', /\d/, { timeout: 30_000 });
	await expect(depth).toBeVisible();
	await look(page, 'engine on');

	const engine = page.getByText('Engine', { exact: true });
	await engine.click();
	await expect(meter).toHaveCount(0);
	await look(page, 'engine off');

	await engine.click();
	await expect(meter).toHaveCount(1);
	const list = page.getByLabel('Moves');
	for (const [uci, san] of [
		['e2e4', 'e4'],
		['e7e5', 'e5'],
		['g1f3', 'Nf3']
	]) {
		await drag(page, uci!);
		await expect(list.getByRole('button', { name: san })).toBeVisible();
	}
	await expect(depth).toBeVisible({ timeout: 30_000 });
	await look(page, 'after a few moves');
};

const FLOWS: Record<ScreenId, Flow> = {
	bot: botGame,
	'friend-local': friendLocal,
	'friend-online': friendOnline,
	review,
	puzzles,
	analysis
};

for (const [form, viewports] of [
	['phone', PHONES],
	['desktop', DESKTOPS]
] as const)
	for (const viewport of viewports) {
		const size = `${viewport.width}×${viewport.height}`;
		test.describe(`at ${size}`, () => {
			test.skip(({ isMobile }) => isMobile !== (form === 'phone'), `a ${form} size`);
			test.use({ viewport, serviceWorkers: 'block' });

			for (const [id, screen] of Object.entries(SCREENS) as [ScreenId, Screen][]) {
				const scroll = form === 'phone' ? ', with nothing to scroll' : '';
				test(`the board, bars, message area and controls of ${screen.title} keep their place in every state at ${size}${scroll}`, async ({
					page,
					browser
				}, info) => {
					test.setTimeout(id === 'review' ? 360_000 : 120_000);
					const seen: Seen[] = [];
					const look: Look = async (on, state) => {
						seen.push({ state, ...(await still(on, screen.root)) });
					};
					try {
						await FLOWS[id](look, { page, browser });
					} finally {
						const out = process.env.BOARD_LAYOUT_OUT;
						if (out) {
							mkdirSync(out, { recursive: true });
							const file = `${info.project.name}-${id}-${viewport.width}x${viewport.height}.json`;
							writeFileSync(
								join(out, file),
								JSON.stringify(
									{ project: info.project.name, screen: id, viewport, seen },
									null,
									'\t'
								)
							);
						}
					}
					expect(seen.map((s) => s.state)).toEqual(screen.states);
					const groups =
						form === 'phone'
							? (screen.phone ?? [{ states: screen.states, shows: SHOWN }])
							: (screen.desktop ?? [{ states: screen.states, shows: SHOWN_ON_DESKTOP }]);
					expect(problemsOf(seen, groups, form === 'phone')).toEqual([]);
				});
			}
		});
	}
