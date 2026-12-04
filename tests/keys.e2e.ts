import { expect, test, type Page } from '@playwright/test';

test.skip(({ isMobile }) => isMobile, 'keyboard shortcuts are for a desktop keyboard');
test.use({ serviceWorkers: 'block' });

const moves = (page: Page) => page.locator('.move-list button.move');

async function start(page: Page, preset: 'Friendly' | 'Challenge') {
	await page.goto('/play?opponent=pip&step=options');
	await page.getByRole('radio', { name: preset }).click();
	await page.getByRole('button', { name: 'Play Pip' }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('cg-board')).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
}

async function point(page: Page, square: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const size = box.width / 8;
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	return { x: box.x + (file + 0.5) * size, y: box.y + (7 - rank + 0.5) * size };
}

async function click(page: Page, uci: string) {
	for (const square of [uci.slice(0, 2), uci.slice(2, 4)]) {
		const at = await point(page, square);
		await page.mouse.click(at.x, at.y);
	}
}

async function typeMovesOn(page: Page) {
	await page.goto('/more/gameplay');
	const toggle = page.getByRole('switch', { name: 'Type moves with the keyboard' });
	await page.getByText('Type moves with the keyboard').click();
	await expect(toggle).toBeChecked();
	await expect.poll(() => storedTypeMoves(page)).toBe(true);
}

/** The typed-moves setting in IndexedDB, once its write has committed. */
function storedTypeMoves(page: Page): Promise<boolean | undefined> {
	return page.evaluate(
		() =>
			new Promise<boolean | undefined>((done) => {
				const open = indexedDB.open('caissa');
				open.onsuccess = () => {
					const get = open.result.transaction('settings').objectStore('settings').get('settings');
					get.onsuccess = () => {
						done(get.result?.typeMoves);
						open.result.close();
					};
					get.onerror = () => done(undefined);
				};
				open.onerror = () => done(undefined);
			})
	);
}

test('arrows, Home and End step through the game, and F flips the board', async ({ page }) => {
	await start(page, 'Challenge');
	await click(page, 'e2e4');
	await expect(moves(page)).toHaveCount(2, { timeout: 15_000 });
	const back = page.getByRole('button', { name: 'Back to game' });

	await page.keyboard.press('ArrowLeft');
	await expect(moves(page).nth(0)).toHaveClass(/current/);
	await expect(back).toBeVisible();
	await page.keyboard.press('ArrowRight');
	await expect(moves(page).nth(1)).toHaveClass(/current/);
	await expect(back).toBeHidden();
	await page.keyboard.press('Home');
	await expect(page.locator('.move-list button.move.current')).toHaveCount(0);
	await expect(back).toBeVisible();
	await page.keyboard.press('End');
	await expect(moves(page).nth(1)).toHaveClass(/current/);
	await expect(back).toBeHidden();

	const wrap = page.locator('.cg-wrap');
	await expect(wrap).toHaveClass(/orientation-white/);
	await page.keyboard.press('f');
	await expect(wrap).toHaveClass(/orientation-black/);
	await page.keyboard.press('f');
	await expect(wrap).toHaveClass(/orientation-white/);
});

test('H goes one hint deeper per press, and Ctrl or Cmd+Z takes back', async ({ page }) => {
	test.setTimeout(60_000);
	await start(page, 'Friendly');
	await click(page, 'e2e4');
	await expect(moves(page)).toHaveCount(2, { timeout: 15_000 });

	const hint = page.locator('main .side .tool').first();
	const headline = page.locator('.coach .headline');
	for (const level of [/./, /Move your \w+\./, /Play \S+\./]) {
		await expect(hint).toHaveText('Hint', { timeout: 20_000 });
		await page.keyboard.press('h');
		await expect(headline.filter({ hasText: level })).toHaveCount(1, { timeout: 20_000 });
	}
	await expect(hint).toBeDisabled();

	await page.keyboard.press('ControlOrMeta+z');
	await expect(moves(page)).toHaveCount(0);
});

test('Shift+R asks before resigning: Esc keeps playing, Enter resigns', async ({ page }) => {
	await start(page, 'Challenge');
	const confirm = page.getByRole('dialog', { name: 'Resign this game?' });

	await page.keyboard.press('Shift+R');
	await expect(confirm).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(confirm).toBeHidden();
	await expect(page.getByRole('heading', { name: 'Pip won' })).toHaveCount(0);

	await page.keyboard.press('Shift+R');
	await expect(confirm).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('heading', { name: 'Pip won' })).toBeVisible();
});

test('? lists the shortcuts of the screen on show', async ({ page }) => {
	await start(page, 'Challenge');
	const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
	await page.keyboard.press('?');
	await expect(sheet).toBeVisible();
	for (const label of ['Previous move', 'Flip board', 'Hint', 'Take back', 'Resign'])
		await expect(sheet.getByText(label, { exact: true })).toBeVisible();
	await expect(sheet.getByText('Next mistake', { exact: true })).toHaveCount(0);
	await page.keyboard.press('?');
	await expect(sheet).toBeHidden();
});

test('with typed moves on, typing a move plays it and letters wait for Alt', async ({ page }) => {
	await typeMovesOn(page);
	await start(page, 'Challenge');

	await page.keyboard.type('e4');
	await expect(moves(page).nth(0)).toHaveText(/e4/);
	await expect(moves(page)).toHaveCount(2, { timeout: 15_000 });

	const chip = page.getByLabel('Typed move');
	await page.keyboard.type('N');
	await expect(chip).toHaveText('N');
	await page.keyboard.type('f3');
	await expect(moves(page).nth(2)).toHaveText(/Nf3/);
	await expect(chip).toBeHidden();
	await expect(moves(page)).toHaveCount(4, { timeout: 15_000 });

	const wrap = page.locator('.cg-wrap');
	await page.keyboard.type('f');
	await expect(chip).toHaveText('f');
	await expect(wrap).toHaveClass(/orientation-white/);
	await page.keyboard.press('Escape');
	await expect(chip).toBeHidden();
	await page.keyboard.press('Alt+f');
	await expect(wrap).toHaveClass(/orientation-black/);
});

test('with typed moves off, typing letters plays nothing and ends nothing', async ({ page }) => {
	await start(page, 'Challenge');
	const url = page.url();
	await page.keyboard.type('Nf3 e4 Bb5 O-O Qd2 Kd1 bxc3 g6');
	await expect(moves(page)).toHaveCount(0);
	await expect(page.getByLabel('Typed move')).toHaveCount(0);
	await expect(page.getByRole('dialog', { name: 'Resign this game?' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Abort' })).toBeVisible();
	expect(page.url()).toBe(url);
});
