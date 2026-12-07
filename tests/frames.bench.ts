/**
 * Measures what the app's animations ask of the page's main thread, on a phone-sized screen
 * (390x844, touch) in WebKit and in Chromium. Start one or more servers first
 * (`bun run build && bunx vite preview`), then:
 *
 *   bun tests/frames.bench.ts [--url http://localhost:4173]... [--runs 5] [--engine webkit]
 *
 * With several `--url`s the runs alternate between them, so load on the machine falls on each
 * alike. Each scenario names the frames in which its motion is under way, its window. For
 * each window the report gives:
 * - `ms`: how long the window lasted, and `frames` the animation frames the page ran in it;
 * - `late`: frames the page missed in the window, against the refresh rate it otherwise kept;
 * - `writes/f`: inline style writes per frame, which a script that moves things frame by frame
 *   makes and an animation the browser runs does not;
 * - `main/f`: the main thread's busy time per refresh in the window, in ms (Chromium only);
 * - `anims`: the animations running in the window, as `property@target`, each with `c` when the
 *   browser can run it off the main thread: Chromium's own verdict, or in WebKit whether it
 *   animates only the properties WebKit hands to Core Animation, on an element outside an SVG.
 *
 * `--json file` also writes every run's rows.
 */
import { chromium, devices, webkit, type Browser, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const options = (name: string) =>
	args.flatMap((arg, i) => (arg === name && args[i + 1] ? [args[i + 1]!] : []));
const urls = options('--url').length ? options('--url') : ['http://localhost:4173'];
const runs = Number(options('--runs')[0] ?? 5);
const engines = options('--engine').length ? options('--engine') : ['webkit', 'chromium'];
const only = options('--only')[0];
const jsonPath = options('--json')[0];

/** The frames a scenario's window covers: those with an element matching `selector`, or with an animation running in `within`. */
interface Span {
	readonly selector?: string;
	readonly within?: string;
	/** Counts view transitions as well. */
	readonly views?: boolean;
}

interface Scenario {
	readonly name: string;
	readonly setup: (page: Page) => Promise<void>;
	readonly act: (page: Page) => Promise<void>;
	readonly windows: Readonly<Record<string, Span>>;
}

interface Frame {
	readonly t: number;
	readonly on: readonly string[];
	readonly writes: number;
}

interface Seen {
	readonly window: string;
	readonly what: string;
	readonly offMain: boolean;
}

declare global {
	interface Window {
		sampled: { list: Frame[]; seen: Seen[]; watch: Record<string, Span> | null };
	}
}

/** Runs in the page from its first script: notes every frame and every inline style write. */
function sampler() {
	const ACCELERATED = new Set([
		'transform',
		'translate',
		'rotate',
		'scale',
		'opacity',
		'filter',
		'backdropFilter'
	]);
	const state: Window['sampled'] = { list: [], seen: [], watch: null };
	window.sampled = state;
	let writes = 0;
	new MutationObserver((records) => (writes += records.length)).observe(document, {
		subtree: true,
		attributes: true,
		attributeFilter: ['style']
	});
	const finite = (a: Animation) =>
		a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity;
	const describe = (el: Element) =>
		el.localName + (el.classList.length ? '.' + [...el.classList].slice(0, 2).join('.') : '');
	let was = new Set<string>();
	const tick = () => {
		const watch = state.watch;
		if (watch) {
			const animations = document.getAnimations().filter(finite);
			const on: string[] = [];
			for (const [name, w] of Object.entries(watch)) {
				const mine = animations.filter((a) => {
					const effect = a.effect as KeyframeEffect | null;
					const target = effect?.target;
					if (effect?.pseudoElement?.startsWith('::view-transition')) return !!w.views;
					return !!w.within && target instanceof Element && !!target.closest(w.within);
				});
				const active = (!!w.selector && !!document.querySelector(w.selector)) || mine.length > 0;
				if (!active) continue;
				on.push(name);
				for (const a of mine) {
					const effect = a.effect as KeyframeEffect;
					const frames = effect.getKeyframes();
					const props = [
						...new Set(
							frames.flatMap((f) =>
								Object.keys(f).filter(
									(k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)
								)
							)
						)
					];
					const target = effect.target!;
					const inSvg = target instanceof SVGElement && !(target instanceof SVGSVGElement);
					const easings = [effect.getTiming().easing, ...frames.map((f) => f.easing ?? 'linear')];
					const offMain =
						props.every((p) => ACCELERATED.has(p)) &&
						!inSvg &&
						!easings.some((e) => /steps|linear\(/.test(String(e)));
					const where = effect.pseudoElement || describe(target);
					const what = `${props.join('+')}@${where}`;
					if (!state.seen.some((s) => s.window === name && s.what === what))
						state.seen.push({ window: name, what, offMain });
				}
			}
			const now = new Set(on);
			for (const name of now) if (!was.has(name)) performance.mark(`frames:${name}:on`);
			for (const name of was) if (!now.has(name)) performance.mark(`frames:${name}:off`);
			was = now;
			state.list.push({ t: performance.now(), on, writes });
		}
		writes = 0;
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
}

const phone = { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } };

/** Waits for nothing to be moving: no view transition, no finite animation, no piece sliding. */
async function still(page: Page) {
	await page.waitForFunction(
		() =>
			!document.documentElement.dataset.navigation &&
			!document.querySelector('cg-board piece.anim, cg-board piece.dragging') &&
			document
				.getAnimations()
				.every(
					(a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity
				),
		undefined,
		{ timeout: 20_000 }
	);
	await page.waitForTimeout(300);
}

const moveCount = (page: Page) => page.locator('.move-list button.move').count();

async function startGame(page: Page) {
	await page.goto('/play?opponent=pip');
	await page.getByRole('radio', { name: /^Pip\b/ }).click();
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('button', { name: 'Play Pip' }).click();
	await page.waitForURL(/\/play\/[^/?]+$/);
	await page.locator('cg-board').waitFor();
	await still(page);
}

/** The middle of a square on the board, White at the bottom. */
async function square(page: Page, name: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const size = box.width / 8;
	const file = name.charCodeAt(0) - 97;
	const rank = Number(name[1]) - 1;
	return { x: box.x + (file + 0.5) * size, y: box.y + (7.5 - rank) * size };
}

/** Drags a piece over 30 steps a frame apart, as a hand does. */
async function dragMove(page: Page, uci: string) {
	const a = await square(page, uci.slice(0, 2));
	const b = await square(page, uci.slice(2, 4));
	await page.mouse.move(a.x, a.y);
	await page.mouse.down();
	for (let i = 1; i <= 30; i++) {
		await page.mouse.move(a.x + ((b.x - a.x) * i) / 30, a.y + ((b.y - a.y) * i) / 30);
		await page.waitForTimeout(16);
	}
	await page.mouse.up();
}

const SCENARIOS: Scenario[] = [
	{
		name: 'drag, then the bot moves',
		setup: startGame,
		act: async (page) => {
			const before = await moveCount(page);
			await dragMove(page, 'e2e4');
			await page.waitForFunction(
				(n) => document.querySelectorAll('.move-list button.move').length >= n + 2,
				before,
				{ timeout: 20_000 }
			);
		},
		windows: {
			drag: { selector: 'cg-board piece.dragging' },
			'bot move': { selector: 'cg-board piece.anim', within: 'cg-board' }
		}
	},
	{
		name: 'game over',
		setup: async (page) => {
			await startGame(page);
			await dragMove(page, 'e2e4');
			await page.waitForFunction(
				() => document.querySelectorAll('.move-list button.move').length >= 2
			);
			await still(page);
			const resign = page.getByRole('button', { name: 'Resign', exact: true });
			if (!(await resign.isVisible()))
				await page
					.getByRole('button', { name: 'Options', exact: true })
					.or(page.getByRole('button', { name: 'More', exact: true }))
					.filter({ visible: true })
					.first()
					.click();
			await resign.click();
			await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).waitFor();
		},
		act: (page) => page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click(),
		windows: { 'game over': { within: 'body' } }
	},
	{
		name: 'sheet open',
		setup: async (page) => {
			await page.goto('/analysis');
			await still(page);
		},
		act: (page) => page.getByRole('button', { name: 'More', exact: true }).click(),
		windows: { sheet: { within: 'dialog' } }
	},
	{
		name: 'screen change',
		setup: async (page) => {
			await page.goto('/more');
			await still(page);
		},
		act: (page) =>
			page
				.getByRole('main')
				.getByRole('link', { name: /^Appearance/ })
				.click(),
		windows: { screen: { selector: 'html[data-navigation]', views: true, within: 'body' } }
	}
];

interface TraceEvent {
	readonly name: string;
	readonly ph: string;
	readonly ts: number;
	readonly dur?: number;
	readonly pid: number;
	readonly tid: number;
	readonly cat: string;
	readonly id2?: { local?: string };
	readonly id?: string;
	readonly args?: { name?: string; data?: Record<string, unknown> };
}

/** The main thread's busy time inside each window, and Chromium's verdict on each animation. */
function readTrace(json: string) {
	const events: TraceEvent[] = JSON.parse(json).traceEvents ?? [];
	const main = events.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
	const marks = events
		.filter((e) => e.cat.includes('blink.user_timing') && e.name.startsWith('frames:'))
		.sort((a, b) => a.ts - b.ts);
	const spans = new Map<string, [number, number][]>();
	const open = new Map<string, number>();
	for (const m of marks) {
		const [, name, edge] = m.name.split(':') as [string, string, string];
		if (edge === 'on') open.set(name, m.ts);
		else if (open.has(name)) {
			spans.set(name, [...(spans.get(name) ?? []), [open.get(name)!, m.ts]]);
			open.delete(name);
		}
	}
	const tasks = events.filter(
		(e) =>
			main &&
			e.pid === main.pid &&
			e.tid === main.tid &&
			e.ph === 'X' &&
			(e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask')
	);
	const busy = new Map<string, { busy: number; span: number }>();
	for (const [name, list] of spans) {
		let b = 0;
		let s = 0;
		for (const [from, to] of list) {
			s += to - from;
			for (const t of tasks) {
				const end = t.ts + (t.dur ?? 0);
				b += Math.max(0, Math.min(end, to) - Math.max(t.ts, from));
			}
		}
		busy.set(name, { busy: b / 1000, span: s / 1000 });
	}
	// Chromium names an animation it could not hand to the compositor with the reasons why.
	const failed = events.filter(
		(e) => e.name === 'Animation' && e.args?.data && 'compositeFailed' in e.args.data
	);
	const failures = failed.map((e) => ({
		failed: Number(e.args!.data!.compositeFailed),
		props: (e.args!.data!.unsupportedProperties as string[] | undefined) ?? []
	}));
	return { busy, failures };
}

interface Row {
	url: string;
	engine: string;
	run: number;
	scenario: string;
	window: string;
	ms: number;
	frames: number;
	late: number;
	writesPerFrame: number;
	mainPerFrame: number | null;
	anims: string;
	failures: string;
}

async function measure(browser: Browser, engine: string, url: string, run: number, s: Scenario) {
	const context = await browser.newContext({ ...phone, baseURL: url, serviceWorkers: 'block' });
	await context.addInitScript(sampler);
	const page = await context.newPage();
	const rows: Row[] = [];
	try {
		await s.setup(page);
		const tracing = engine === 'chromium';
		if (tracing)
			await browser.startTracing(page, {
				categories: [
					'toplevel',
					'devtools.timeline',
					'blink.user_timing',
					'blink.animations',
					'disabled-by-default-devtools.timeline'
				]
			});
		await page.evaluate(
			(w) => {
				window.sampled.list = [];
				window.sampled.seen = [];
				window.sampled.watch = w;
			},
			s.windows as Record<string, Span>
		);
		await s.act(page);
		await page.waitForTimeout(200);
		await still(page);
		const { list, seen } = await page.evaluate(() => {
			window.sampled.watch = null;
			return { list: window.sampled.list, seen: window.sampled.seen };
		});
		const trace = tracing ? readTrace((await browser.stopTracing()).toString()) : null;
		const gaps = list
			.slice(1)
			.map((f, i) => f.t - list[i]!.t)
			.sort((a, b) => a - b);
		const period = gaps[Math.floor(gaps.length / 2)] ?? 1000 / 60;
		for (const name of Object.keys(s.windows)) {
			const mine = list
				.map((f, i) => ({ f, prev: list[i - 1] }))
				.filter(({ f }) => f.on.includes(name));
			if (!mine.length) continue;
			const ms = mine.reduce((sum, { f, prev }) => sum + (prev ? f.t - prev.t : 0), 0);
			const late = mine.reduce(
				(sum, { f, prev }) =>
					sum + (prev ? Math.max(0, Math.round((f.t - prev.t) / period) - 1) : 0),
				0
			);
			const writes = mine.reduce((sum, { f }) => sum + f.writes, 0);
			const b = trace?.busy.get(name);
			rows.push({
				url,
				engine,
				run,
				scenario: s.name,
				window: name,
				ms: Math.round(ms),
				frames: mine.length,
				late,
				writesPerFrame: +(writes / mine.length).toFixed(1),
				mainPerFrame: b && b.span > 0 ? +((b.busy / b.span) * period).toFixed(2) : null,
				anims: seen
					.filter((x) => x.window === name)
					.map((x) => `${x.what}${x.offMain ? ' c' : ''}`)
					.join(', '),
				failures: trace
					? trace.failures
							.filter((f) => f.failed)
							.map((f) => `${f.failed}:${f.props.join('+')}`)
							.join(' ')
					: ''
			});
		}
	} catch (error) {
		console.error(`${engine} ${url} ${s.name}: ${(error as Error).message.split('\n')[0]}`);
	} finally {
		await context.close();
	}
	return rows;
}

const all: Row[] = [];
for (const engine of engines) {
	const browser = await (engine === 'webkit' ? webkit : chromium).launch();
	try {
		for (let run = 1; run <= runs; run++)
			for (const s of SCENARIOS) {
				if (only && !s.name.includes(only)) continue;
				for (const url of run % 2 ? urls : [...urls].reverse())
					all.push(...(await measure(browser, engine, url, run, s)));
			}
	} finally {
		await browser.close();
	}
}

const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	return s.length ? s[Math.floor((s.length - 1) / 2)]! : NaN;
};
const range = (xs: number[]) => (xs.length ? `${Math.min(...xs)}–${Math.max(...xs)}` : '');
const head = [
	'engine',
	'window',
	'url',
	'n',
	'ms',
	'frames',
	'late',
	'writes/f',
	'main/f',
	'anims'
];
console.log(head.join('\t'));
const keys = [...new Set(all.map((r) => `${r.engine}\t${r.window}\t${r.url}`))];
for (const key of keys) {
	const rows = all.filter((r) => `${r.engine}\t${r.window}\t${r.url}` === key);
	const col = (f: (r: Row) => number | null) => {
		const xs = rows.map(f).filter((x): x is number => x !== null);
		return xs.length ? `${median(xs)} (${range(xs)})` : '-';
	};
	console.log(
		[
			key,
			rows.length,
			col((r) => r.ms),
			col((r) => r.frames),
			col((r) => r.late),
			col((r) => r.writesPerFrame),
			col((r) => r.mainPerFrame),
			[...new Set(rows.flatMap((r) => r.anims.split(', ')).filter(Boolean))].join(', ')
		].join('\t')
	);
}
const failures = [
	...new Set(all.flatMap((r) => (r.failures ? [`${r.url} ${r.window}: ${r.failures}`] : [])))
];
if (failures.length) console.log('\nChromium could not composite:\n' + failures.join('\n'));
if (jsonPath) await writeFile(jsonPath, JSON.stringify(all, null, '\t'));
