/**
 * Counts the web workers a game against a Maia bot runs in WebKit with an iPhone's user agent,
 * and the WebAssembly memory each one holds. Each worker's script is served with a prelude that
 * records every `WebAssembly.Memory` it makes or instantiates, so the sizes are the buffers the
 * engine and the runtime actually use, read from inside each worker after every bot move.
 *
 * Build and serve the app first (`bun run build && bunx vite preview`), then:
 *
 *   bun tests/workers.bench.ts [--url http://localhost:4173] [--bot Saoirse] [--moves 8] [--preset Friendly]
 */
import { expect, webkit, devices, type Page, type Worker } from '@playwright/test';
import { drag, moves, safeMoves, startBotGame } from './app.ts';

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
	const at = args.indexOf(name);
	return at >= 0 ? args[at + 1]! : fallback;
};
const url = option('--url', 'http://localhost:4173');
const bot = option('--bot', 'Saoirse');
const plies = Number(option('--moves', '8'));
const preset = option('--preset', 'Friendly') as 'Friendly' | 'Challenge';

/** Runs first in every worker: keeps each WebAssembly memory the worker makes. */
const PRELUDE = `(() => {
	const memories = (self.__memories = []);
	const keep = (instance) => {
		for (const value of Object.values(instance.exports))
			if (value instanceof WebAssembly.Memory && !memories.includes(value)) memories.push(value);
	};
	const Memory = WebAssembly.Memory;
	WebAssembly.Memory = function (descriptor) {
		const memory = new Memory(descriptor);
		memories.push(memory);
		return memory;
	};
	WebAssembly.Memory.prototype = Memory.prototype;
	const instantiate = WebAssembly.instantiate;
	WebAssembly.instantiate = async (...a) => {
		const out = await instantiate(...a);
		keep(out.instance ?? out);
		return out;
	};
	const streaming = WebAssembly.instantiateStreaming;
	if (streaming)
		WebAssembly.instantiateStreaming = async (...a) => {
			const out = await streaming(...a);
			keep(out.instance);
			return out;
		};
})();
`;

const MB = 1024 * 1024;

async function memoriesOf(worker: Worker): Promise<number[]> {
	return worker
		.evaluate(() =>
			((self as unknown as { __memories?: WebAssembly.Memory[] }).__memories ?? []).map(
				(m) => m.buffer.byteLength
			)
		)
		.catch(() => []);
}

async function report(page: Page, label: string) {
	const rows = await Promise.all(
		page
			.workers()
			.map(async (w) => ({ url: new URL(w.url()).pathname, bytes: await memoriesOf(w) }))
	);
	const total = rows.flatMap((r) => r.bytes).reduce((a, b) => a + b, 0);
	console.log(
		`${label}: ${rows.length} workers, ${(total / MB).toFixed(1)} MB of WebAssembly memory`
	);
	for (const row of rows)
		console.log(
			`  ${row.url.padEnd(48)} ${row.bytes.map((b) => `${(b / MB).toFixed(1)} MB`).join(' + ') || '-'}`
		);
	return { workers: rows.length, total };
}

const browser = await webkit.launch();
const context = await browser.newContext({
	...devices['iPhone 13'],
	baseURL: url,
	serviceWorkers: 'block'
});
await context.route(
	/\/(engine\/stockfish[^/]*\.js|_app\/immutable\/workers\/[^/]*\.js)$/,
	async (route) => {
		const response = await route.fetch();
		await route.fulfill({ response, body: PRELUDE + (await response.text()) });
	}
);
const page = await context.newPage();
const errors: string[] = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await startBotGame(page, bot, { colour: 'White', time: 'None', preset });
const quiet = ['e2e3', 'g1f3', 'b1c3', 'f1e2', 'd2d3', 'c1d2', 'a2a3', 'h2h3', 'a1b1'];
let peak = { workers: 0, total: 0 };
for (let i = 0; i < plies; i++) {
	const before = await moves(page).count();
	const legal = await safeMoves(page);
	const uci = quiet.find((move) => legal.includes(move)) ?? legal[0]!;
	quiet.splice(quiet.indexOf(uci), 1);
	await drag(page, uci);
	await expect.poll(() => moves(page).count()).toBe(before + 1);
	// A coach that stops the game on a poor move lets it go on.
	const go = page.getByRole('button', { name: 'Continue' });
	await expect
		.poll(
			async () => {
				if (await go.isVisible()) await go.click({ timeout: 1_000 }).catch(() => undefined);
				return moves(page).count();
			},
			{ timeout: 30_000 }
		)
		.toBeGreaterThanOrEqual(before + 2);
	// The player thinks: the session's analysis runs meanwhile.
	await page.waitForTimeout(3_000);
	const now = await report(page, `after bot move ${i + 1}`);
	if (now.total > peak.total) peak = now;
}
const chip = await page.getByRole('button', { name: 'Stockfish' }).count();
console.log(
	`peak: ${peak.workers} workers, ${(peak.total / MB).toFixed(1)} MB; Stockfish chip shown: ${chip > 0}`
);
if (errors.length) console.log(`console errors:\n  ${errors.join('\n  ')}`);
await browser.close();
