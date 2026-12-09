import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
	controlled,
	dealt,
	drag,
	installed,
	open,
	openSolver,
	playQuietly,
	puzzleStage,
	resign,
	startBotGame
} from './app.ts';

/** Maia's worker, the model and onnxruntime's WebAssembly, which a Maia bot loads as it starts. */
const MAIA = /\/_app\/immutable\/workers\/.+\.(js|wasm)$|\/maia\/maia3-5m\.onnx$/;

test('keeps working offline once the service worker is in control', async ({ page, context }) => {
	await installed(page);

	await context.setOffline(true);
	const response = await page.reload();

	expect(response?.fromServiceWorker()).toBe(true);
	await expect(page).toHaveTitle(/caissa/);
	await expect(page.locator('body > div')).not.toBeEmpty();
});

/** The app as a first visit installs it, launched again with no network. */
async function launchedOffline(page: Page) {
	await installed(page);
	await page.context().setOffline(true);
	await page.reload();
}

/** Every error the page logs, its workers' included. */
function errorsOf(page: Page): string[] {
	const errors: string[] = [];
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text());
	});
	return errors;
}

/** Which of Maia's files the page loaded, by path, as they arrive. */
function maiaFiles(page: Page): Set<string> {
	const loaded = new Set<string>();
	page.on('response', (response) => {
		const path = new URL(response.url()).pathname;
		if (MAIA.test(path) && response.ok()) loaded.add(path);
	});
	return loaded;
}

/**
 * Plays a game against a Maia bot to its end, and checks that Maia played it: its worker, model
 * and runtime loaded, and it never failed over to Stockfish.
 */
async function playMaia(page: Page, bot: string) {
	const errors = errorsOf(page);
	const loaded = maiaFiles(page);
	await startBotGame(page, bot, { preset: 'Challenge', colour: 'White', time: 'None' });
	await playQuietly(page, 4);
	await expect.poll(() => loaded.size, { timeout: 20_000 }).toBe(3);
	await playQuietly(page, 1);
	await expect(page.getByRole('button', { name: 'Stockfish' })).toHaveCount(0);
	expect(errors.filter((e) => /maia/i.test(e))).toEqual([]);
	return loaded;
}

/** The result card sums the game up from its analysis, and the review opens on it. */
async function analysed(page: Page, bot: string) {
	const card = page.getByRole('dialog', { name: `${bot} won` });
	await expect(card.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/, { timeout: 60_000 });
	await card.getByRole('link', { name: 'Game review' }).click();
	await expect(page).toHaveURL(/\/review\/[^/]+$/);
	await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
}

test.describe('with no network from the first launch after the install', () => {
	test.describe.configure({ timeout: 180_000 });

	test('a game against a Stockfish bot ends analysed, with its review', async ({ page }) => {
		await launchedOffline(page);
		await startBotGame(page, 'Pip', { preset: 'Challenge', colour: 'White', time: 'None' });
		await playQuietly(page, 4);
		await resign(page);
		await analysed(page, 'Pip');
	});

	test('a game against a Maia bot is Maia’s, and ends analysed, with its review', async ({
		page
	}) => {
		await launchedOffline(page);
		await playMaia(page, 'Ingrid');
		await resign(page);
		await analysed(page, 'Ingrid');
	});

	test('deals a puzzle, which plays to its end', async ({ page }) => {
		await launchedOffline(page);
		await openSolver(page);
		const puzzle = await dealt(page);
		for (let i = 1; i < puzzle.moves.length; i += 2) {
			await drag(page, puzzle.moves[i]!);
			if (i + 2 >= puzzle.moves.length) break;
			await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'false');
			await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true');
		}
		await expect(page.getByText('Solved!')).toBeVisible();
	});

	test('the analysis board runs its engine', async ({ page }) => {
		await launchedOffline(page);
		await open(page, 'analysis');
		await expect(page.getByText(/^Depth \d+$/)).toBeVisible({ timeout: 30_000 });
	});
});

const TYPES: Readonly<Record<string, string>> = {
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.wasm': 'application/wasm',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.woff2': 'font/woff2'
};

/**
 * Serves build/ as a static host does, and from `update()` on a later build of it: another
 * version, whose Maia worker has a new name, as any change to the worker's code gives it.
 */
async function host() {
	const sw = await readFile('build/service-worker.js', 'utf8');
	const version = /version:`(\w+)`/.exec(sw)![1]!;
	const worker = /_app\/immutable\/workers\/(worker-[\w-]+)\.js/.exec(sw)![1]!;
	const renamed = `${worker}-next`;
	let updated = false;
	const server = createServer(async (request, response) => {
		let path = new URL(request.url!, 'http://host').pathname;
		if (updated) path = path.replace(renamed, worker);
		const file = join('build', path.endsWith('/') ? `${path}index.html` : path);
		const body = await readFile(file).catch(() => readFile('build/index.html'));
		const type = TYPES[extname(file)] ?? 'application/octet-stream';
		response.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
		response.end(
			updated && /\.(js|html)$/.test(file)
				? body.toString().replaceAll(version, `${version}0`).replaceAll(worker, renamed)
				: body
		);
	});
	await new Promise<void>((listening) => server.listen(0, listening));
	const { port } = server.address() as { port: number };
	return {
		url: `http://localhost:${port}`,
		renamed,
		update: () => (updated = true),
		close: () => new Promise((closed) => server.close(closed))
	};
}

const update = test.extend<{ site: Awaited<ReturnType<typeof host>> }>({
	site: async ({}, use) => {
		const site = await host();
		await use(site);
		await site.close();
	},
	baseURL: async ({ site }, use) => use(site.url)
});

update(
	'a new build installed online plays a Maia bot at its first launch with no network',
	async ({ page, context, site }) => {
		update.setTimeout(180_000);
		await installed(page);
		site.update();
		// The app looks for a new build as it starts and every so often; this looks at once.
		await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
		await expect
			.poll(
				() =>
					page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
				{ timeout: 60_000 }
			)
			.toBe(true);

		await context.setOffline(true);
		await page.close();
		const launched = await context.newPage();
		await open(launched, 'home');
		await controlled(launched);
		const loaded = await playMaia(launched, 'Ingrid');
		expect([...loaded].some((path) => path.includes(site.renamed))).toBe(true);
	}
);
