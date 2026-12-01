import { expect, test, type Page } from '@playwright/test';

/** Clicks the centre of a square on a board seen from White's side. */
async function clickSquare(page: Page, square: string) {
	const box = (await page.locator('.board-frame').boundingBox())!;
	const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
	const rank = Number(square[1]) - 1;
	const size = box.width / 8;
	await page.mouse.click(box.x + (file + 0.5) * size, box.y + (7.5 - rank) * size);
}

test('steps through a pasted PGN, shows engine lines and branches a variation', async ({
	page
}) => {
	await page.goto('/analysis');
	await page.getByRole('button', { name: 'Load', exact: true }).click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('PGN or FEN').fill('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *');
	await sheet.getByRole('button', { name: 'Load', exact: true }).click();

	const moves = page.getByLabel('Moves');
	await expect(moves.getByRole('button', { name: 'a6' })).toBeVisible();
	for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next move' }).click();
	await expect(moves.getByRole('button', { name: 'e5' })).toHaveClass(/current/);

	await expect(page.getByText(/^Depth \d+$/)).toBeVisible({ timeout: 30_000 });
	await expect(page.getByRole('list').filter({ hasText: /\d\. / }).first()).toBeVisible();

	await clickSquare(page, 'd2');
	await clickSquare(page, 'd4');
	await expect(page.locator('.variation').getByRole('button', { name: 'd4' })).toHaveClass(
		/current/
	);
	await expect(moves.getByRole('button', { name: 'Nf3' })).toBeVisible();
});

test('places the eval bar above the board on a phone and beside it on a desktop', async ({
	page
}, testInfo) => {
	await page.goto('/analysis');
	const board = page.locator('.board-frame');
	const bar = page.getByRole('meter', { name: 'Evaluation' });
	await expect(bar).toHaveAttribute('aria-valuetext', /\d/, { timeout: 30_000 });
	const b = (await board.boundingBox())!;
	const e = (await bar.boundingBox())!;
	const phone = testInfo.project.name === 'phone';

	if (phone) {
		expect(e.x).toBeCloseTo(b.x, 0);
		expect(e.width).toBeCloseTo(b.width, 0);
		expect(e.height).toBeLessThan(20);
		expect(e.y + e.height).toBeLessThan(b.y);
	} else {
		expect(e.y).toBeCloseTo(b.y, 0);
		expect(e.height).toBeCloseTo(b.height, 0);
		expect(e.x + e.width).toBeLessThan(b.x);
	}

	// With the engine off the bar keeps no room of its own.
	await page.getByText('Engine', { exact: true }).click();
	await expect(bar).toHaveCount(0);
	const off = (await board.boundingBox())!;
	expect(off.width).toBeCloseTo(b.width, 0);
	if (phone) expect(off.y).toBeLessThan(b.y);
	else expect(off).toEqual(b);
});
