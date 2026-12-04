import { expect, test, type Browser, type Page } from '@playwright/test';

/** A second person on their own device: a fresh browser context with this project's device. */
async function person(browser: Browser, name: string): Promise<Page> {
	const { defaultBrowserType: _, ...use } = test.info().project.use as Record<string, unknown>;
	const context = await browser.newContext(use);
	const page = await context.newPage();
	await page.goto('/more/profile');
	const input = page.getByLabel('Your name');
	await input.fill(name);
	await input.press('Tab');
	await expect(input).toHaveValue(name);
	return page;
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

const moves = (page: Page) => page.locator('.move-list button.move');

async function point(page: Page, square: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const size = box.width / 8;
	const white = await page.locator('.cg-wrap.orientation-white').count();
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	const [x, y] = white ? [file, 7 - rank] : [7 - file, rank];
	return { x: box.x + (x + 0.5) * size, y: box.y + (y + 0.5) * size };
}

async function play(page: Page, other: Page, uci: string) {
	const before = await moves(page).count();
	const a = await point(page, uci.slice(0, 2));
	const b = await point(page, uci.slice(2, 4));
	await page.mouse.move(a.x, a.y);
	await page.mouse.down();
	for (let i = 1; i <= 8; i++) {
		await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
		await page.waitForTimeout(16);
	}
	await page.mouse.up();
	await expect(moves(page)).toHaveCount(before + 1);
	await expect(moves(other)).toHaveCount(before + 1);
}

const narrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;

test('two friends agree on terms, play, reload and agree a draw', async ({ browser }) => {
	test.setTimeout(120_000);
	const ana = await person(browser, 'Ana');
	const bo = await person(browser, 'Bo');

	await ana.goto('/friend');
	await expect(ana).toHaveURL(/\/p\/[\w-]+$/);
	await expect(ana.getByText('Send your friend the link below.')).toBeVisible();

	await bo.goto(await inviteOf(ana));
	// The key leaves the address bar as soon as the page has read it.
	await expect(bo).toHaveURL(/\/p\/[\w-]+$/);
	await expect(bo.getByRole('heading', { name: 'Game with Ana' })).toBeVisible();
	await expect(ana.getByRole('heading', { name: 'Game with Bo' })).toBeVisible();

	// Bo asks for a clock, and nothing changes until Ana agrees.
	await bo.getByRole('button', { name: 'Change terms' }).click();
	await bo.getByRole('radio', { name: '10 min' }).click();
	await bo.keyboard.press('Escape');
	await expect(ana.getByText('Bo changed this')).toBeVisible();
	await expect(ana.getByRole('button', { name: 'Ready' })).toHaveCount(0);
	await ana.getByRole('button', { name: 'Agree to the change' }).click();
	for (const page of [ana, bo]) await expect(page.getByText('Both agree').first()).toBeVisible();

	await ana.getByRole('button', { name: 'Ready' }).click();
	await bo.getByRole('button', { name: 'Ready' }).click();
	for (const page of [ana, bo]) {
		await expect(page.locator('cg-board')).toBeVisible();
		// The lobby has stepped into the game, which takes moves from here.
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	}

	const anaWhite = (await ana.locator('.cg-wrap.orientation-white').count()) > 0;
	const [white, black] = anaWhite ? [ana, bo] : [bo, ana];
	await play(white, black, 'e2e4');
	await play(black, white, 'e7e5');
	await play(white, black, 'g1f3');
	await play(black, white, 'b8c6');

	// Black's page goes away mid-game and comes back to the same game.
	await black.reload();
	await expect(moves(black)).toHaveCount(4);
	await play(white, black, 'f1c4');
	await play(black, white, 'g8f6');

	// Black offers a draw on White's turn, by its shortcut where there is a keyboard.
	if (narrow(black)) {
		await black.getByRole('button', { name: 'More' }).click();
		await black.getByRole('button', { name: 'Offer draw' }).click();
	} else {
		await black.keyboard.press('d');
		await black.getByRole('dialog').getByRole('button', { name: 'Offer draw' }).click();
	}
	await expect(black.getByText('You offered a draw.')).toBeVisible();
	const blackName = black === ana ? 'Ana' : 'Bo';
	await expect(white.getByText(`${blackName} offers a draw.`)).toBeVisible();
	await white.getByRole('button', { name: 'Accept' }).click();
	for (const page of [ana, bo])
		await expect(page.getByRole('dialog', { name: 'Draw' })).toBeVisible({ timeout: 10_000 });

	await ana.goto('/games');
	await expect(ana.getByText('Bo').filter({ visible: true }).first()).toBeVisible();
});

/**
 * Gives the page's next loads a `closeStore()` that closes every connection they opened to the
 * store, as WebKit does when its storage process exits.
 */
async function closable(page: Page) {
	await page.context().addInitScript(() => {
		const opened: IDBDatabase[] = [];
		const open = indexedDB.open.bind(indexedDB);
		indexedDB.open = (name, version) => {
			const request = open(name, version);
			request.addEventListener('success', () => opened.push(request.result));
			return request;
		};
		Object.assign(window, {
			closeStore: () => {
				for (const db of opened) db.close();
			}
		});
	});
}

test('a friend whose browser closed the store before Ready reloads back into the game', async ({
	browser
}) => {
	test.setTimeout(120_000);
	const ana = await person(browser, 'Ana');
	const bo = await person(browser, 'Bo');
	await closable(bo);

	await ana.goto('/friend');
	await expect(ana.getByText('Send your friend the link below.')).toBeVisible();
	await bo.goto(await inviteOf(ana));
	await expect(bo.getByRole('heading', { name: 'Game with Ana' })).toBeVisible();
	await bo.evaluate(() => (window as unknown as { closeStore(): void }).closeStore());

	await ana.getByRole('button', { name: 'Ready' }).click();
	await bo.getByRole('button', { name: 'Ready' }).click();
	for (const page of [ana, bo]) {
		await expect(page.locator('cg-board')).toBeVisible();
		// The lobby has stepped into the game, which takes moves from here.
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	}
	const anaWhite = (await ana.locator('.cg-wrap.orientation-white').count()) > 0;
	const [white, black] = anaWhite ? [ana, bo] : [bo, ana];
	await play(white, black, 'e2e4');
	await play(black, white, 'e7e5');

	await bo.reload();
	await expect(moves(bo)).toHaveCount(2);
	await play(white, black, 'g1f3');
});

test('a room open in a second tab waits there until the first lets it go', async ({ browser }) => {
	const ana = await person(browser, 'Ana');
	await ana.goto('/friend');
	await expect(ana).toHaveURL(/\/p\/[\w-]+$/);
	await expect(ana.getByText('Send your friend the link below.')).toBeVisible();
	const second = await ana.context().newPage();
	await second.goto(new URL(ana.url()).pathname);
	await expect(second.getByText('This game is open in another tab or window.')).toBeVisible();
	await expect(second.getByText('Send your friend the link below.')).toHaveCount(0);
	await ana.close();
	await expect(second.getByText('Send your friend the link below.')).toBeVisible();
});

/** Two friends in a room who both pressed Ready, on the game screen. */
async function seated(browser: Browser): Promise<[Page, Page]> {
	const ana = await person(browser, 'Ana');
	const bo = await person(browser, 'Bo');
	await ana.goto('/friend');
	await expect(ana.getByText('Send your friend the link below.')).toBeVisible();
	await bo.goto(await inviteOf(ana));
	await expect(bo.getByRole('heading', { name: 'Game with Ana' })).toBeVisible();
	await ana.getByRole('button', { name: 'Ready' }).click();
	await bo.getByRole('button', { name: 'Ready' }).click();
	for (const page of [ana, bo]) {
		await expect(page.locator('cg-board')).toBeVisible();
		// The lobby has stepped into the game, which takes moves from here.
		await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	}
	return [ana, bo];
}

test("on a phone the friend's bar sits under the title, the moves under the board", async ({
	browser,
	isMobile
}) => {
	test.skip(!isMobile, 'the strip and the bars stack on a phone');
	const [ana] = await seated(browser);
	const navbar = (await ana.locator('.navbar').boundingBox())!;
	const top = (await ana.locator('[data-region="opponent"]').boundingBox())!;
	const bottom = (await ana.locator('[data-region="own"]').boundingBox())!;
	const strip = (await ana.locator('[data-region="strip"]').boundingBox())!;
	expect(top.y).toBeCloseTo(navbar.y + navbar.height, 0);
	expect(strip.y).toBeCloseTo(bottom.y + bottom.height, 0);
	await expect(ana.getByRole('navigation', { name: 'Main' })).toBeHidden();
});

test("a friend's rematch offer is accepted from the one rematch button", async ({ browser }) => {
	const [ana, bo] = await seated(browser);
	if (narrow(ana)) await ana.getByRole('button', { name: 'More' }).click();
	await ana.getByRole('button', { name: 'Abort' }).click();
	for (const page of [ana, bo])
		await expect(page.getByRole('dialog', { name: 'Game aborted' })).toBeVisible();
	await bo.getByRole('dialog').getByRole('button', { name: 'Rematch' }).click();
	await expect(ana.getByText('Bo wants a rematch.')).toBeVisible();
	await ana.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

	const rematch = ana
		.getByRole('button', { name: /rematch|play again/i })
		.filter({ visible: true });
	await expect(rematch).toHaveCount(1);
	await expect(rematch).toHaveText('Accept rematch');
	await rematch.click();
	for (const page of [ana, bo]) await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(ana.getByText('Bo wants a rematch.')).toHaveCount(0);
});
