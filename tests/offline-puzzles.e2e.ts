import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { installed, open } from './app.ts';

const SHARDS = readdirSync('static/lichess-puzzles')
	.filter((f) => f.endsWith('.json'))
	.map((f) => `/lichess-puzzles/${f}`)
	.sort();
const { bands } = JSON.parse(readFileSync('src/lib/puzzles/catalog.json', 'utf8')) as {
	bands: { count: number }[];
};
const PUZZLES = new Intl.NumberFormat('en').format(bands.reduce((sum, b) => sum + b.count, 0));

// Each test downloads every shard (up to 30 s, and 5 s for each check around it), reloads (two
// 5 s checks), and one waits up to 30 s for the service worker to take control: 80 s at most,
// with room for the page loads.
test.describe.configure({ timeout: 90_000 });

async function download(page: Page) {
	const fetched = new Set<string>();
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname;
		if (SHARDS.includes(path)) fetched.add(path);
	});
	await open(page, 'data');
	const row = page.locator('.row', { hasText: 'Offline puzzles' });
	await expect(row).toContainText(`${PUZZLES} puzzles,`);
	await row.getByRole('button', { name: 'Download' }).click();
	await expect(row).toContainText(`${PUZZLES} puzzles saved on this device`, { timeout: 30_000 });
	await expect(row.getByRole('button')).toHaveCount(0);
	expect([...fetched].sort()).toEqual(SHARDS);
	return row;
}

/** The row reads its state back from the cache: a reload finds every shard saved. */
async function reloadedSaved(page: Page, row: Locator) {
	await page.reload();
	await expect(row).toContainText(`${PUZZLES} puzzles saved on this device`);
	await expect(row.getByRole('button')).toHaveCount(0);
}

test.describe('with no service worker in control', () => {
	test.use({ serviceWorkers: 'block' });
	// Playwright's WebKit empties the Cache API on a reload while service workers are blocked.
	test.skip(({ browserName }) => browserName === 'webkit');

	test('settings saves every puzzle shard itself, and still shows it after a reload', async ({
		page
	}) => {
		await reloadedSaved(page, await download(page));
	});

	test('the puzzles hub says when every puzzle plays offline', async ({ page }) => {
		await open(page, 'puzzles');
		await expect(
			page.getByRole('link', { name: 'Save every puzzle for offline play' })
		).toBeVisible();
		await download(page);
		await open(page, 'puzzles');
		await expect(page.getByText(`All ${PUZZLES} puzzles play offline.`)).toBeVisible();
	});
});

test('the app installs with every puzzle shard, which answer offline', async ({
	page,
	context
}) => {
	await installed(page);
	await open(page, 'data');
	const row = page.locator('.row', { hasText: 'Offline puzzles' });
	await expect(row).toContainText(`${PUZZLES} puzzles saved on this device`);
	await expect(row.getByRole('button')).toHaveCount(0);
	await context.setOffline(true);
	const answered = await page.evaluate(
		(paths) =>
			Promise.all(
				paths.map((p) =>
					fetch(p).then(
						(r) => r.ok,
						() => false
					)
				)
			),
		SHARDS
	);
	expect(answered).toEqual(SHARDS.map(() => true));
});
