import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
	clickTool,
	dealt,
	drag,
	importGame,
	moves,
	open,
	openReview,
	openSolver,
	play,
	puzzleStage,
	seatFriends,
	settled,
	startBotGame,
	startLocalGame,
	wrongMove
} from './app.ts';

/**
 * Every board screen holds its layout still: from one state to the next the board, the player
 * bars, the message area and the controls keep the same box, and on a phone, where each speaks
 * over its board and has rows of its own under it, those too, and nothing scrolls.
 *
 * With `BOARD_LAYOUT_OUT=<dir>` set, each test writes every box it measured to
 * `<dir>/<project>-<screen>-<width>x<height>.json`.
 */

const REGIONS = [
	'top',
	'speech',
	'opponent',
	'board',
	'own',
	'strip',
	'actions',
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

/** A game's phone speaks over the board, in place of a message area under it. */
const GAME_ON_PHONE: readonly Region[] = ['speech', 'opponent', 'board', 'own', 'controls'];
const game = (states: readonly string[]) => ({
	states,
	phone: [{ states, shows: GAME_ON_PHONE }],
	desktop: [{ states, shows: SHOWN_ON_DESKTOP }]
});

const SCREENS = {
	bot: {
		title: 'a bot game',
		root: 'game',
		...game(['start', 'coach speaking', 'premoves queued', 'game over'])
	},
	'friend-local': {
		title: 'a game against a friend on this device',
		root: 'game',
		...game(['start', 'after a few moves', 'game over'])
	},
	'friend-online': {
		title: 'a game against a friend online',
		root: 'game',
		...game(['start', 'draw offered', 'game over'])
	},
	review: {
		title: 'a review',
		root: 'review',
		states: ['summary while analysing', 'summary', 'first move', 'mistake', 'retry'],
		// On a phone the summary has no board; move by move the coach speaks over it.
		phone: [
			{ states: ['summary while analysing', 'summary'], shows: ['controls'] },
			{
				states: ['first move', 'mistake', 'retry'],
				shows: ['speech', 'board', 'strip', 'actions', 'controls']
			}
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
		states: ['start', 'wrong move', 'solved'],
		phone: [
			{
				states: ['start', 'wrong move', 'solved'],
				shows: ['speech', 'board', 'own', 'strip', 'controls']
			}
		]
	},
	analysis: {
		title: 'the analysis board',
		root: 'analysis',
		states: ['engine on', 'engine off', 'after a few moves'],
		// The analysis tab's phone has the tab bar where the controls would be.
		phone: [
			{
				states: ['engine on', 'engine off', 'after a few moves'],
				shows: ['speech', 'opponent', 'board', 'own', 'strip']
			}
		]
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
	await settled(page);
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

/** What the screen says out loud: the coach, the bot, a prompt. */
const said = (page: Page) => page.locator('[aria-live="polite"]:visible').filter({ hasText: /\S/ });

/** Resigns and closes the result card. */
async function resign(page: Page, result: string | RegExp) {
	await clickTool(page, 'Resign');
	await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
	await closeResult(page, result);
}

async function closeResult(page: Page, result: string | RegExp) {
	const card = page.getByRole('dialog', { name: result });
	await expect(card).toBeVisible({ timeout: 10_000 });
	await card.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
}

const botGame: Flow = async (look, { page }) => {
	// The bot's engine loads only while `held` is unset, so it can be kept thinking.
	let held: Promise<void> | null = null;
	await page.route('**/engine/**', async (route) => {
		if (held) await held;
		await route.continue();
	});
	await startBotGame(page, 'Pip', { colour: 'White', time: 'None', preset: 'Friendly' });
	await expect(said(page)).not.toHaveCount(0);
	await look(page, 'start');

	// Caissa's hint comes in under the bot's greeting, its headline in bold.
	await page.getByRole('button', { name: 'Hint' }).click();
	await expect(page.locator('.said-head:visible')).not.toHaveCount(0, { timeout: 30_000 });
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
	await startLocalGame(page, { colour: 'White', time: 'None' });
	await look(page, 'start');
	for (const uci of ['e2e4', 'e7e5', 'g1f3', 'b8c6']) await play(page, uci);
	await look(page, 'after a few moves');
	await resign(page, /won/);
	await look(page, 'game over');
};

const friendOnline: Flow = async (look, { page, browser }) => {
	// Each on a device the size of this test's screen.
	const [ana, bo] = await seatFriends(browser, {
		viewport: page.viewportSize(),
		serviceWorkers: 'block'
	});
	try {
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
		await clickTool(black, 'Offer draw');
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
	await importGame(page);
	await openReview(page);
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

const puzzles: Flow = async (look, { page }) => {
	await openSolver(page);
	const puzzle = await dealt(page);
	await look(page, 'start');

	await drag(page, wrongMove(puzzle.fen, puzzle.moves));
	await expect(page.getByText(/ is incorrect$/)).toBeVisible();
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
	await open(page, 'analysis');
	const meter = page.getByRole('meter', { name: 'Evaluation' });
	const depth = page.getByText(/^Depth \d+$/);
	await expect(meter).toHaveAttribute('aria-valuetext', /\d/, { timeout: 30_000 });
	await expect(depth).toBeVisible();
	await look(page, 'engine on');

	const engine = page
		.getByText('Engine', { exact: true })
		.or(page.getByRole('button', { name: /^Turn the engine (on|off)$/ }));
	await engine.click();
	await expect(meter).toHaveCount(0);
	await look(page, 'engine off');

	await engine.click();
	await expect(meter).toHaveCount(1);
	// The line's moves: under a phone's board, in the card beside a wider one.
	const list = page.locator('[data-region="strip"] .move-list, .tree').filter({ visible: true });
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
