/**
 * Times the app's launch on the analysis board to that board, and the first sync of an account of 2,000 games,
 * in desktop Chromium. It seeds the account on a running `caissa serve --signup open`, then
 * launches each build in a fresh browser context in turn, the builds alternating run by run.
 * A build with the account screens links the context to the account before the timed launch,
 * through the account's link, with its first pull held back, so the launch is the one that
 * pulls the games. Serve each build with `vite preview` proxied to the server, then:
 *
 *   bun tests/sync-launch.bench.ts --server http://127.0.0.1:8790 [--runs 5] <url> ...
 */
import { chromium, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { toBase64Url } from '#lib/online/bytes.ts';
import { game } from '#lib/store/fixtures.ts';
import type { GameId } from '#lib/store/index.ts';
import { recordKey } from '#lib/store/records.ts';
import { syncClient } from '#lib/sync/client.ts';
import { deriveKeys, nameOf } from '#lib/sync/keys.ts';
import { seal } from '#lib/sync/seal.ts';

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
	const at = args.indexOf(name);
	return at >= 0 ? args.splice(at, 2)[1]! : fallback;
};
const server = option('--server', 'http://127.0.0.1:8790');
const runs = Number(option('--runs', '5'));
const urls = args;
const GAMES = 2000;

/** Sixty plies with clocks and a result: a game of about 1.3 KB of JSON. */
const MOVES = Array.from(
	{ length: 60 },
	(_, i) => `${'abcdefgh'[i % 8]}${(i % 6) + 2}${'hgfedcba'[i % 8]}${(i % 5) + 3}`
);

async function seed(): Promise<string> {
	const key = toBase64Url(randomBytes(32));
	const keys = await deriveKeys(key);
	const client = syncClient({ origin: server, credentials: keys });
	await client.createAccount();
	const writes = await Promise.all(
		Array.from({ length: GAMES }, async (_, i) => {
			const id = `00000000-0000-7000-8000-${String(i).padStart(12, '0')}`;
			const name = await nameOf(keys, recordKey({ kind: 'game', id: id as GameId }));
			const value = game({
				id,
				createdAt: 1_700_000_000_000 + i,
				updatedAt: 1_700_000_000_000 + i,
				moves: MOVES as never,
				clocks: MOVES.map((_, ply) => 300_000 - ply * 4_000),
				timeControl: { initialMs: 300_000, incrementMs: 2_000 }
			});
			return { name, base: 0, blob: await seal(keys, name, 1, { kind: 'game', value }) };
		})
	);
	for (let i = 0; i < writes.length; i += 400) {
		const answer = await client.push(writes.slice(i, i + 400));
		if (answer.accepted.length !== Math.min(400, writes.length - i))
			throw new Error('the seed push was refused in part');
	}
	return key;
}

/** Notes when the first board enters the page, a frame after it does. */
function probe() {
	new MutationObserver((_, observer) => {
		if (!document.querySelector('cg-board')) return;
		observer.disconnect();
		requestAnimationFrame(() => Object.assign(window, { firstBoard: performance.now() }));
	}).observe(document, { childList: true, subtree: true });
}

function games(page: Page): Promise<{ count: number; at: number }> {
	return page.evaluate(
		() =>
			new Promise((done) => {
				const open = indexedDB.open('caissa');
				open.onsuccess = () => {
					const count = open.result.transaction('games').objectStore('games').count();
					count.onsuccess = () => {
						done({ count: count.result, at: performance.now() });
						open.result.close();
					};
				};
			})
	);
}

const browser = await chromium.launch();
const key = await seed();
const results = new Map<string, { launch: number[]; pull: number[] }>(
	urls.map((url) => [url, { launch: [], pull: [] }])
);

for (let run = 0; run < runs; run++)
	for (const url of urls) {
		const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		await context.addInitScript(probe);
		const first = await context.newPage();
		await first.goto(url);
		await first.evaluate(() => navigator.serviceWorker?.ready);
		// A build with the account screens links from the account's link. Only the request that
		// checks the key goes through; every page of changes waits for the timed launch.
		await context.route('**/sync/v1/changes**', (route) =>
			new URL(route.request().url()).searchParams.get('since') === String(Number.MAX_SAFE_INTEGER)
				? route.continue()
				: route.abort()
		);
		await first.goto(new URL(`/account/link#${key}`, url).href);
		const syncs = await first
			.getByRole('heading', { name: 'Link this device?' })
			.waitFor({ timeout: 5_000 })
			.then(
				() => true,
				() => false
			);
		if (syncs) {
			await first.getByRole('button', { name: 'Link', exact: true }).click();
			await first.waitForURL('**/settings');
		}
		await context.unroute('**/sync/v1/changes**');
		await first.close();

		const page = await context.newPage();
		await page.goto(new URL('/analysis', url).href);
		const launch = (await (
			await page.waitForFunction(() => (window as { firstBoard?: number }).firstBoard)
		).jsonValue()) as number;
		const result = results.get(url)!;
		result.launch.push(launch);
		if (syncs) {
			for (;;) {
				const { count, at } = await games(page);
				if (count >= GAMES) {
					result.pull.push(at);
					break;
				}
				if (at > 60_000) throw new Error(`${count} games after a minute`);
				await page.waitForTimeout(100);
			}
		}
		await context.close();
		console.log(
			`run ${run + 1} ${url}: launch ${launch.toFixed(0)} ms${syncs ? `, ${GAMES} games in ${result.pull.at(-1)!.toFixed(0)} ms` : ''}`
		);
	}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const span = (xs: number[]) => `${Math.min(...xs).toFixed(0)}–${Math.max(...xs).toFixed(0)}`;
for (const [url, { launch, pull }] of results) {
	console.log(
		`${url}: first board median ${median(launch).toFixed(0)} ms (${span(launch)}) over ${launch.length} runs` +
			(pull.length
				? `; ${GAMES} games pulled, median ${median(pull).toFixed(0)} ms (${span(pull)})`
				: '')
	);
}
await browser.close();
