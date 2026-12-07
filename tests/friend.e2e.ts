import { expect, test, type Page } from '@playwright/test';
import {
	clickTool,
	inviteOf,
	moves,
	open,
	openRoom,
	person,
	play,
	seatFriends,
	settled
} from './app.ts';

/** Plays a move on one friend's device and waits for the other's to show it. */
async function playTo(page: Page, other: Page, uci: string) {
	await play(page, uci);
	await expect(moves(other)).toHaveCount(await moves(page).count());
}

const narrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;

test('two friends agree on terms, play, reload and agree a draw', async ({ browser }) => {
	test.setTimeout(120_000);
	const ana = await person(browser, 'Ana');
	const bo = await person(browser, 'Bo');

	await openRoom(ana);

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
		await settled(page);
	}

	const anaWhite = (await ana.locator('.cg-wrap.orientation-white').count()) > 0;
	const [white, black] = anaWhite ? [ana, bo] : [bo, ana];
	await playTo(white, black, 'e2e4');
	await playTo(black, white, 'e7e5');
	await playTo(white, black, 'g1f3');
	await playTo(black, white, 'b8c6');

	// Black's page goes away mid-game and comes back to the same game.
	await black.reload();
	await expect(moves(black)).toHaveCount(4);
	await playTo(white, black, 'f1c4');
	await playTo(black, white, 'g8f6');

	// Black offers a draw on White's turn, by its shortcut where there is a keyboard.
	if (narrow(black)) await clickTool(black, 'Offer draw');
	else {
		await black.keyboard.press('d');
		await black.getByRole('dialog').getByRole('button', { name: 'Offer draw' }).click();
	}
	await expect(black.getByText('You offered a draw.')).toBeVisible();
	const blackName = black === ana ? 'Ana' : 'Bo';
	await expect(white.getByText(`${blackName} offers a draw.`)).toBeVisible();
	await white.getByRole('button', { name: 'Accept' }).click();
	for (const page of [ana, bo])
		await expect(page.getByRole('dialog', { name: 'Draw' })).toBeVisible({ timeout: 10_000 });

	await open(ana, 'games');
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

	await openRoom(ana);
	await bo.goto(await inviteOf(ana));
	await expect(bo.getByRole('heading', { name: 'Game with Ana' })).toBeVisible();
	await bo.evaluate(() => (window as unknown as { closeStore(): void }).closeStore());

	await ana.getByRole('button', { name: 'Ready' }).click();
	await bo.getByRole('button', { name: 'Ready' }).click();
	for (const page of [ana, bo]) {
		await expect(page.locator('cg-board')).toBeVisible();
		// The lobby has stepped into the game, which takes moves from here.
		await settled(page);
	}
	const anaWhite = (await ana.locator('.cg-wrap.orientation-white').count()) > 0;
	const [white, black] = anaWhite ? [ana, bo] : [bo, ana];
	await playTo(white, black, 'e2e4');
	await playTo(black, white, 'e7e5');

	await bo.reload();
	await expect(moves(bo)).toHaveCount(2);
	await playTo(white, black, 'g1f3');
});

test('a room open in a second tab waits there until the first lets it go', async ({ browser }) => {
	const ana = await person(browser, 'Ana');
	await openRoom(ana);
	const second = await ana.context().newPage();
	await second.goto(new URL(ana.url()).pathname);
	await expect(second.getByText('This game is open in another tab or window.')).toBeVisible();
	await expect(second.getByText('Send your friend the link below.')).toHaveCount(0);
	await ana.close();
	await expect(second.getByText('Send your friend the link below.')).toBeVisible();
});

test("on a phone Caissa speaks under the title, the friend's bar over the board, the moves under it", async ({
	browser,
	isMobile
}) => {
	test.skip(!isMobile, 'the strip and the bars stack on a phone');
	const [ana] = await seatFriends(browser);
	const navbar = (await ana.locator('.navbar').boundingBox())!;
	const speech = (await ana.locator('[data-region="speech"]').boundingBox())!;
	const top = (await ana.locator('[data-region="opponent"]').boundingBox())!;
	const board = (await ana.locator('[data-region="board"]').boundingBox())!;
	const bottom = (await ana.locator('[data-region="own"]').boundingBox())!;
	const strip = (await ana.locator('[data-region="strip"]').boundingBox())!;
	expect(speech.y).toBeCloseTo(navbar.y + navbar.height, 0);
	expect(top.y).toBeCloseTo(speech.y + speech.height, 0);
	expect(board.y).toBeCloseTo(top.y + top.height, 0);
	expect(strip.y).toBeCloseTo(bottom.y + bottom.height, 0);
	await expect(ana.getByRole('navigation', { name: 'Main' })).toBeHidden();
});

test("a friend's rematch offer is accepted from the one rematch button", async ({ browser }) => {
	const [ana, bo] = await seatFriends(browser);
	await clickTool(ana, 'Abort');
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

test('Back from the lobby returns to Play', async ({ page }) => {
	await open(page, 'play');
	await page
		.getByText(/friend online/i)
		.first()
		.click();
	await expect(page).toHaveURL(/\/p\/[\w-]+$/);
	await expect(page.getByText('Send your friend the link below.')).toBeVisible();
	await page.getByRole('button', { name: 'Back' }).filter({ visible: true }).first().click();
	await expect(page).toHaveURL(/\/play$/);
});
