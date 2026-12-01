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
