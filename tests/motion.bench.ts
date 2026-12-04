/**
 * Films the app's screen changes, steps, selections and late arrivals, on a phone (WebKit,
 * 390x844) and a desktop (Chromium, 1440x900), and reports for each how it moved. Start a
 * server first (`bun run build && bunx vite preview`), then:
 *
 *   bun tests/motion.bench.ts [--url http://localhost:4173] [--video dir] [--only text]
 *
 * Every animation frame is sampled in the page. For each change the report counts:
 * - `screen`: frames in which a view transition is part way through, so 0 is a cut;
 * - `parts`: for each watched part of the screen, the frames in which something in it is part
 *   way through an animation or transition of its own, so 0 is a cut there;
 * - `blank`: frames in which the screen's content area shows nothing;
 * - `chrome`: frames in which a bar of one screen is drawn apart from that screen, over the
 *   other one, as a tab bar left in place over a screen sliding in;
 * - `shift`: the layout shift Chromium reports over the change (not measured in WebKit).
 *
 * With `--video`, each layout is recorded to `<dir>/<layout>.webm` with the start of every
 * change in `<dir>/<layout>.tsv`, in seconds from the start of the video.
 */
import { chromium, devices, webkit, type Browser, type Page } from '@playwright/test';
import { mkdir, rename, writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const option = (name: string) => {
	const at = args.indexOf(name);
	return at >= 0 ? args[at + 1] : undefined;
};
const url = option('--url') ?? 'http://localhost:4173';
const videoDir = option('--video');
const only = option('--only');

type Layout = 'phone' | 'desktop';

interface Change {
	readonly name: string;
	/** Where the change starts, reached before the frames are counted. */
	readonly from?: (page: Page) => Promise<void>;
	readonly act: (page: Page) => Promise<void>;
	/** The parts of the screen whose own animations count, as CSS selectors by name. */
	readonly watch?: Readonly<Record<string, string>>;
}

interface Sample {
	readonly screen: boolean;
	readonly parts: readonly string[];
	readonly blank: boolean;
	readonly chrome: boolean;
}

declare global {
	interface Window {
		motion: { samples: Sample[]; shift: number };
	}
}

/** Runs in the page from its first script: samples every frame. */
function sampler() {
	const BARS = ['tabbar', 'navbar', 'status-band'];
	const midway = (animation: Animation) => {
		const timing = animation.effect?.getComputedTiming();
		if (!timing || timing.iterations === Infinity || animation.playState !== 'running')
			return false;
		const progress = timing.progress ?? 0;
		return progress > 0 && progress < 1;
	};
	window.motion = { samples: [], shift: 0 };
	try {
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries())
				window.motion.shift += (entry as PerformanceEntry & { value: number }).value;
		}).observe({ type: 'layout-shift', buffered: false });
	} catch {
		// WebKit reports no layout shifts.
	}
	const tick = () => {
		const animations = document.getAnimations();
		const pseudo = (animation: Animation) =>
			(animation.effect as KeyframeEffect | null)?.pseudoElement ?? '';
		const transitions = animations.filter((a) => pseudo(a).startsWith('::view-transition'));
		const named = new Set(transitions.map(pseudo));
		// Set before the change, in storage so that it outlives a page load.
		const watch: Record<string, string> = JSON.parse(sessionStorage.getItem('motion') ?? '{}');
		const moving = animations
			.filter((animation) => !pseudo(animation) && midway(animation))
			.map((animation) => (animation.effect as KeyframeEffect | null)?.target)
			.filter((target) => target instanceof Element);
		const parts = Object.keys(watch).filter((name) =>
			moving.some((target) => target.closest(watch[name]!) !== null)
		);
		const main = document.querySelector('main');
		const blank =
			!!main && main.innerText.trim() === '' && !main.querySelector('cg-board, img, svg, canvas');
		const chrome = BARS.some(
			(bar) =>
				named.has(`::view-transition-old(${bar})`) !== named.has(`::view-transition-new(${bar})`)
		);
		window.motion.samples.push({ screen: transitions.some(midway), parts, blank, chrome });
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
}

const tab = (name: string) => async (page: Page) => {
	await page
		.getByRole('navigation', { name: 'Main' })
		.filter({ visible: true })
		.getByRole('link', { name, exact: true })
		.click();
};
const visit = (path: string) => async (page: Page) => {
	await page.goto(path);
	await settle(page);
};
const back = async (page: Page) => {
	await page.getByRole('button', { name: 'Back' }).filter({ visible: true }).first().click();
};
const click = (role: 'link' | 'button' | 'radio', name: string) => async (page: Page) => {
	await page.getByRole(role, { name, exact: true }).filter({ visible: true }).first().click();
};

/** Waits for no view transition and no animation part way through. */
async function settle(page: Page) {
	await page.waitForFunction(
		() =>
			!document.documentElement.dataset.navigation &&
			document
				.getAnimations()
				.every(
					(a) => a.effect?.getComputedTiming().iterations === Infinity || a.playState !== 'running'
				),
		undefined,
		{ timeout: 10_000 }
	);
	await page.waitForTimeout(150);
}

const REVIEW = '/review/e2e-review-game';

function changes(layout: Layout): Change[] {
	const phone = layout === 'phone';
	return [
		{ name: 'tab Home → Puzzles', from: visit('/'), act: tab('Puzzles') },
		{ name: 'tab Puzzles → Analysis', act: tab('Analysis') },
		{ name: 'tab Analysis → More', act: tab('More') },
		{ name: 'tab More → Home', act: tab('Home') },
		{ name: 'push Home → Play', from: visit('/'), act: click('link', 'Play') },
		{
			name: 'pop Play → Home',
			act: phone ? back : tab('Home')
		},
		{ name: 'push More → Appearance', from: visit('/more'), act: click('link', 'Appearance') },
		{ name: 'pop Appearance → More', act: back },
		{ name: 'push Home → review', from: visit('/'), act: click('link', 'Review') },
		{
			name: 'step review summary → moves',
			act: click('button', 'Start review'),
			watch: { message: '[data-region=message]', controls: '[data-region=controls]' }
		},
		{
			name: 'review next mistake (coach line)',
			act: click('button', 'Next mistake'),
			watch: { message: '[data-region=message]' }
		},
		{
			name: 'step review moves → summary',
			act: phone ? back : (page) => page.goBack().then(() => undefined)
		},
		...(phone
			? [
					{
						name: 'step Play bots → options',
						from: visit('/play?opponent=pip'),
						act: click('button', 'Choose')
					},
					{ name: 'step Play options → bots', act: back }
				]
			: []),
		{
			name: 'select a bot',
			from: visit('/play?opponent=pip'),
			act: click('radio', 'Tobi 300'),
			watch: { card: phone ? '.dock .bar' : '.hero', tile: '.choices' }
		},
		{
			name: 'assists Custom (expand)',
			from: visit(phone ? '/play?opponent=pip&step=options' : '/play?opponent=pip'),
			act: click('radio', 'Custom'),
			watch: { toggles: '.toggles', below: '.start' }
		},
		{
			name: 'assists Friendly (collapse)',
			act: click('radio', 'Friendly'),
			watch: { toggles: '.toggles', below: '.start' }
		},
		{
			name: 'toggle a setting',
			from: visit('/more/gameplay'),
			act: async (page) => page.getByText('Show legal moves').click(),
			watch: { toggle: '.toggle' }
		},
		{
			name: 'engine off (collapse)',
			from: visit('/analysis'),
			act: async (page) =>
				phone
					? page.getByRole('button', { name: 'Engine' }).click()
					: page.locator('.engine-head').getByText('Engine').click(),
			watch: { message: '[data-region=message]' }
		},
		{
			name: 'Home fills in on load',
			act: async (page) => {
				await page.goto('/');
			},
			watch: { main: 'main', sidebar: '.side' }
		}
	];
}

async function prepare(page: Page) {
	await page.goto('/more/data');
	await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
	await page.getByText('Imported 1 game.').waitFor();
	await page.goto(REVIEW);
	await page
		.getByRole('button', { name: 'Start review' })
		.filter({ visible: true })
		.and(page.locator(':enabled'))
		.waitFor({ timeout: 300_000 });
	await page.waitForFunction(() => !document.querySelector('[role=status]'), undefined, {
		timeout: 300_000
	});
}

interface Row {
	layout: Layout;
	name: string;
	screen: number;
	parts: string;
	blank: number;
	chrome: number;
	shift: string;
}

async function run(layout: Layout, browser: Browser): Promise<Row[]> {
	const options =
		layout === 'phone'
			? { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }
			: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } };
	const context = await browser.newContext({
		...options,
		baseURL: url,
		serviceWorkers: 'block',
		...(videoDir ? { recordVideo: { dir: videoDir, size: options.viewport } } : {})
	});
	await context.addInitScript(sampler);
	const page = await context.newPage();
	const started = Date.now();
	const marks: string[] = [];
	await prepare(page);
	const rows: Row[] = [];
	for (const change of changes(layout)) {
		if (only && !change.name.includes(only)) continue;
		try {
			if (change.from) await change.from(page);
		} catch (error) {
			console.error(`${layout} ${change.name}: ${(error as Error).message.split('\n')[0]}`);
			continue;
		}
		await page.evaluate((watch) => {
			sessionStorage.setItem('motion', JSON.stringify(watch));
			window.motion.samples = [];
			window.motion.shift = 0;
		}, change.watch ?? {});
		marks.push(`${((Date.now() - started) / 1000).toFixed(2)}\t${change.name}`);
		try {
			await change.act(page);
			await page.waitForTimeout(100);
			await settle(page);
		} catch (error) {
			console.error(`${layout} ${change.name}: ${(error as Error).message.split('\n')[0]}`);
			continue;
		}
		const { samples, shift } = await page.evaluate(() => window.motion);
		const count = (key: 'screen' | 'blank' | 'chrome') => samples.filter((s) => s[key]).length;
		rows.push({
			layout,
			name: change.name,
			screen: count('screen'),
			parts: Object.keys(change.watch ?? {})
				.map((part) => `${part} ${samples.filter((s) => s.parts.includes(part)).length}`)
				.join(', '),
			blank: count('blank'),
			chrome: count('chrome'),
			shift: layout === 'desktop' ? shift.toFixed(3) : ''
		});
	}
	await context.close();
	if (videoDir) {
		const video = await page.video()?.path();
		if (video) await rename(video, `${videoDir}/${layout}.webm`);
		await writeFile(`${videoDir}/${layout}.tsv`, marks.join('\n') + '\n');
	}
	return rows;
}

if (videoDir) await mkdir(videoDir, { recursive: true });
const engines = { phone: webkit, desktop: chromium } as const;
const rows: Row[] = [];
for (const layout of ['phone', 'desktop'] as const) {
	const browser = await engines[layout].launch();
	try {
		rows.push(...(await run(layout, browser)));
	} finally {
		await browser.close();
	}
}

const head = ['layout', 'change', 'screen', 'parts', 'blank', 'chrome', 'shift'];
console.log(head.join('\t'));
for (const r of rows)
	console.log([r.layout, r.name, r.screen, r.parts, r.blank, r.chrome, r.shift].join('\t'));
