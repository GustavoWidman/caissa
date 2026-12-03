import { expect, test, type Browser, type Page } from '@playwright/test';
import { syncClient } from '#lib/sync/client.ts';
import { deriveKeys, keyIn } from '#lib/sync/keys.ts';

interface RecordSync {
	key: string;
	rev: number | null;
	change: number;
	pushed: number;
}

/** What the store's `sync` table holds, read straight from IndexedDB. */
function syncStates(page: Page): Promise<RecordSync[]> {
	return page.evaluate(
		() =>
			new Promise<RecordSync[]>((done) => {
				const open = indexedDB.open('caissa');
				open.onsuccess = () => {
					const all = open.result.transaction('sync').objectStore('sync').getAll();
					all.onsuccess = () => {
						done(all.result);
						open.result.close();
					};
				};
			})
	);
}

/** Waits until the device holds `key` and has pushed every change it made. */
async function pushed(page: Page, key: string) {
	await expect
		.poll(async () => {
			const states = await syncStates(page);
			return states.some((s) => s.key === key) && states.every((s) => s.change <= s.pushed);
		})
		.toBe(true);
}

/** A device of the player's: a fresh browser context with this project's device. */
async function device(browser: Browser): Promise<Page> {
	const { defaultBrowserType: _, ...use } = test.info().project.use as Record<string, unknown>;
	const page = await (await browser.newContext(use)).newPage();
	await page.goto('/');
	return page;
}

const syncStatus = (page: Page) =>
	page.getByRole('region', { name: 'Account' }).getByRole('status');

/** Turns sync on in Settings, and resolves to the link Link a device shows. */
async function turnOn(page: Page): Promise<string> {
	await page.goto('/settings');
	await page.getByRole('button', { name: 'Turn on' }).click();
	await expect(syncStatus(page)).toHaveText(/^Synced /);
	await page.getByRole('link', { name: 'Link a device' }).click();
	const key = (await page.getByTestId('sync-key').textContent())!.trim();
	return `${new URL(page.url()).origin}/account/link#${key}`;
}

/** Pastes another device's link into Link this device. */
async function join(page: Page, link: string) {
	await page.goto('/settings');
	await page.getByRole('link', { name: /^Link this device/ }).click();
	await page.getByLabel('Link or key').fill(link);
	await page.getByRole('button', { name: 'Link', exact: true }).click();
	await expect(page).toHaveURL(/\/settings$/);
	await expect(syncStatus(page)).toHaveText(/^Synced /);
}

/** Two devices of one account. */
async function pair(browser: Browser): Promise<[Page, Page]> {
	const phone = await device(browser);
	const laptop = await device(browser);
	await join(laptop, await turnOn(phone));
	return [phone, laptop];
}

async function drag(page: Page, uci: string) {
	const main = page.getByRole('main');
	const box = (await main.locator('cg-board').boundingBox())!;
	const size = box.width / 8;
	const at = (square: string) => {
		const file = square.charCodeAt(0) - 97;
		const rank = Number(square[1]) - 1;
		return { x: box.x + (file + 0.5) * size, y: box.y + (7 - rank + 0.5) * size };
	};
	const a = at(uci.slice(0, 2));
	const b = at(uci.slice(2, 4));
	await page.mouse.move(a.x, a.y);
	await page.mouse.down();
	for (let i = 1; i <= 8; i++) {
		await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
		await page.waitForTimeout(16);
	}
	await page.mouse.up();
}

/** Starts a game against Pip as White and plays a move. Resolves to the game's id. */
async function playOne(page: Page): Promise<string> {
	await page.goto('/play');
	await page.getByRole('radio', { name: /^Pip\b/ }).click();
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: 'Challenge' }).click();
	await page.getByRole('button', { name: 'Play Pip' }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	await drag(page, 'g1f3');
	await expect(page.locator('.move-list button.move')).not.toHaveCount(0);
	return new URL(page.url()).pathname.split('/').pop()!;
}

test('two devices with one key each play a game while the other is offline, and both end with both', async ({
	browser
}) => {
	test.setTimeout(120_000);
	const [phone, laptop] = await pair(browser);

	await laptop.context().setOffline(true);
	const first = await playOne(phone);
	await pushed(phone, `game:${first}`);

	await phone.context().setOffline(true);
	await laptop.context().setOffline(false);
	const second = await playOne(laptop);
	await pushed(laptop, `game:${second}`);
	await phone.context().setOffline(false);

	for (const page of [phone, laptop]) {
		await expect
			.poll(async () => (await syncStates(page)).map((s) => s.key))
			.toEqual(expect.arrayContaining([`game:${first}`, `game:${second}`]));
		await page.goto('/games');
		for (const id of [first, second])
			await expect(page.locator(`a[href$="/play/${id}"]`).first()).toBeAttached();
	}
});

test('a setting changed on one device reaches the other', async ({ browser }) => {
	test.setTimeout(90_000);
	const [phone, laptop] = await pair(browser);
	await laptop.goto('/settings');
	await expect(laptop.getByRole('radio', { name: 'Green' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
	await laptop.context().setOffline(true);

	await phone.goto('/settings');
	await phone.getByRole('radio', { name: 'Brown' }).click();
	await pushed(phone, 'settings:settings');
	await laptop.context().setOffline(false);

	await expect(laptop.getByRole('radio', { name: 'Brown' })).toHaveAttribute(
		'aria-checked',
		'true'
	);
});

test('a device linked through the screens shows the account’s games, and erasing it alone leaves them on the account', async ({
	browser
}) => {
	test.setTimeout(120_000);
	const phone = await device(browser);
	const game = await playOne(phone);
	const link = await turnOn(phone);
	await pushed(phone, `game:${game}`);
	const played = (page: Page) => page.locator(`a[href$="/play/${game}"]`).first();

	const laptop = await device(browser);
	await join(laptop, link);
	// The sidebar counts the game the sync wrote, with no navigation to read the games again.
	if (test.info().project.name === 'desktop')
		await expect(laptop.getByRole('link', { name: /^Games\s*1$/ }).first()).toBeVisible();
	await laptop.goto('/games');
	await expect(played(laptop)).toBeAttached();

	await laptop.goto('/settings');
	await laptop.getByRole('button', { name: 'Erase', exact: true }).click();
	const dialog = laptop.getByRole('dialog', { name: 'Erase all data?' });
	await expect(dialog.getByRole('radio', { name: /^This device only/ })).toBeChecked();
	await dialog.getByRole('button', { name: 'Erase' }).click();
	await expect(laptop.getByText('This device is erased and signed out.')).toBeVisible();
	await expect(laptop.getByRole('button', { name: 'Turn on' })).toBeVisible();
	await laptop.goto('/games');
	await expect(laptop.getByText(/^No games yet/)).toBeVisible();

	// The account still holds the game: the phone keeps it, and a new device gets it.
	await phone.goto('/settings');
	await phone.getByRole('button', { name: 'Sync now' }).click();
	await expect(syncStatus(phone)).toHaveText(/^Synced /);
	await phone.goto('/games');
	await expect(played(phone)).toBeAttached();
	const tablet = await device(browser);
	await join(tablet, link);
	await tablet.goto('/games');
	await expect(played(tablet)).toBeAttached();
});

test('a device offers to restore the account a server lost, from its own games', async ({
	browser,
	baseURL
}) => {
	const phone = await device(browser);
	const game = await playOne(phone);
	const link = await turnOn(phone);
	await pushed(phone, `game:${game}`);
	const keys = await deriveKeys(keyIn(link)!);
	await syncClient({ origin: baseURL!, credentials: keys }).deleteAccount();

	await phone.goto('/settings');
	await phone.getByRole('button', { name: 'Sync now' }).click();
	await expect(syncStatus(phone)).toHaveText('The server has no account for this device');
	await phone.getByRole('button', { name: 'Restore' }).click();
	await expect(syncStatus(phone)).toHaveText(/^Synced /);

	const laptop = await device(browser);
	await join(laptop, link);
	await laptop.goto('/games');
	await expect(laptop.locator(`a[href$="/play/${game}"]`).first()).toBeAttached();
});

test('a server without sync shows no account', async ({ page }) => {
	await page.route('**/sync/v1', (route) => route.fulfill({ status: 404, body: 'not found' }));
	const asked = page.waitForResponse('**/sync/v1');
	await page.goto('/settings');
	await asked;
	await expect(page.getByRole('heading', { name: 'Data' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Account' })).toHaveCount(0);
});
