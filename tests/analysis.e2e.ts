import { expect, test, type Page } from '@playwright/test';

async function clickSquare(page: Page, square: string) {
	const box = (await page.locator('.board-frame').boundingBox())!;
	const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
	const rank = Number(square[1]) - 1;
	const size = box.width / 8;
	await page.mouse.click(box.x + (file + 0.5) * size, box.y + (7.5 - rank) * size);
}

/** Opens the Load sheet, which a phone keeps behind More. */
async function openLoad(page: Page) {
	if (page.viewportSize()!.width < 760) await page.getByRole('button', { name: 'More' }).click();
	await page.getByRole('button', { name: 'Load', exact: true }).click();
}

test('steps through a pasted PGN, shows engine lines and branches a variation', async ({
	page
}) => {
	await page.goto('/analysis');
	await openLoad(page);
	const sheet = page.getByRole('dialog', { name: 'Load a position' });
	await sheet.getByLabel('PGN or FEN').fill('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *');
	await sheet.getByRole('button', { name: 'Load', exact: true }).click();

	const moves = page.getByLabel('Moves');
	await expect(moves.getByRole('button', { name: 'a6' })).toBeVisible();
	for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next move' }).click();
	await expect(moves.getByRole('button', { name: 'e5' })).toHaveClass(/current/);
	await expect(page.getByTitle("C20 King's Pawn Game")).toBeVisible();

	await expect(page.getByText(/^Depth \d+$/)).toBeVisible({ timeout: 30_000 });
	await expect(page.getByRole('list').filter({ hasText: /\d\. / }).first()).toBeVisible();

	await clickSquare(page, 'd2');
	await clickSquare(page, 'd4');
	await expect(page.locator('.variation').getByRole('button', { name: 'd4' })).toHaveClass(
		/current/
	);
	await expect(page.getByTitle('C20 Center Game')).toBeVisible();
	await expect(moves.getByRole('button', { name: 'Nf3' })).toBeVisible();
});

test('places the eval bar above the board on a phone and beside it on a desktop, and the board stays put without it', async ({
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
		// Over the edge-to-edge board, inset alike from both edges of the screen.
		const inset = e.x - b.x;
		expect(inset).toBeGreaterThan(0);
		expect(b.x + b.width - (e.x + e.width)).toBeCloseTo(inset, 0);
		expect(e.height).toBeLessThan(20);
		expect(e.y + e.height).toBeLessThan(b.y);
	} else {
		expect(e.y).toBeCloseTo(b.y, 0);
		expect(e.height).toBeCloseTo(b.height, 0);
		expect(e.x + e.width).toBeLessThan(b.x);
	}

	await page.getByText('Engine', { exact: true }).click();
	await expect(bar).toHaveCount(0);
	expect(await board.boundingBox()).toEqual(b);
});

test('arrows and square highlights drawn by hand, with the mouse or by tapping', async ({
	page
}) => {
	await page.goto('/analysis');
	const box = (await page.locator('.board-frame').boundingBox())!;
	const size = box.width / 8;
	const at = (square: string) => ({
		x: box.x + (square.charCodeAt(0) - 'a'.charCodeAt(0) + 0.5) * size,
		y: box.y + (8.5 - Number(square[1])) * size
	});
	const arrows = page.locator('svg.arrows path.brush-green');

	// Chessground reads the square under the pointer once a frame, so the button is held a moment.
	const from = at('g1');
	const to = at('f3');
	await page.mouse.move(from.x, from.y);
	await page.mouse.down({ button: 'right' });
	await page.mouse.move(to.x, to.y, { steps: 6 });
	await page.waitForTimeout(50);
	await page.mouse.up({ button: 'right' });
	await expect(arrows).toHaveCount(1);
	const e4 = at('e4');
	await page.mouse.click(e4.x, e4.y, { button: 'right', delay: 50 });
	await expect(page.locator('square.highlight:visible')).toHaveCount(1);
	await page.mouse.click(e4.x, e4.y, { button: 'right', delay: 50 });
	await expect(page.locator('square.highlight:visible')).toHaveCount(0);

	await page.getByRole('button', { name: /^Draw/ }).click();
	await clickSquare(page, 'd2');
	await clickSquare(page, 'd4');
	await expect(arrows).toHaveCount(2);
	await clickSquare(page, 'd2');
	await clickSquare(page, 'd4');
	await expect(arrows).toHaveCount(1);
});

async function drag(page: Page, from: string, to: string) {
	const box = (await page.locator('.board-frame').boundingBox())!;
	const size = box.width / 8;
	const at = (square: string) => ({
		x: box.x + (square.charCodeAt(0) - 'a'.charCodeAt(0) + 0.5) * size,
		y: box.y + (8.5 - Number(square[1])) * size
	});
	const a = at(from);
	const b = at(to);
	await page.mouse.move(a.x, a.y);
	await page.mouse.down();
	for (let i = 1; i <= 8; i++) {
		await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
		await page.waitForTimeout(16);
	}
	await page.mouse.up();
}

const pieceOn = (page: Page, square: string) =>
	page.evaluate(
		(key) =>
			[...document.querySelectorAll('cg-board piece')]
				.filter((el) => (el as HTMLElement & { cgKey?: string }).cgKey === key)
				.filter((el) => !el.classList.contains('fading'))
				.map((el) => el.className)
				.join(' '),
		square
	);

test('the board keeps following the moves after a promotion picked while the engine runs', async ({
	page
}) => {
	await page.goto('/analysis?fen=' + encodeURIComponent('8/4P1k1/8/8/8/8/6K1/8 w - - 0 1'));
	await expect(page.getByRole('meter', { name: 'Evaluation' })).toHaveAttribute(
		'aria-valuetext',
		/\d/,
		{ timeout: 30_000 }
	);
	await clickSquare(page, 'e7');
	await clickSquare(page, 'e8');
	const queen = page.getByRole('button', { name: /queen/i }).first();
	await expect(queen).toBeVisible();
	await page.waitForTimeout(1_000);
	await queen.click();
	await expect.poll(() => pieceOn(page, 'e8')).toMatch(/queen/);

	await page.keyboard.press('ArrowLeft');
	await expect.poll(() => pieceOn(page, 'e7')).toMatch(/pawn/);
	expect(await pieceOn(page, 'e8')).toBe('');
});

test('a drag lands on the right squares after the engine is turned off and on', async ({
	page
}) => {
	await page.goto('/analysis');
	await expect(page.getByRole('meter', { name: 'Evaluation' })).toHaveCount(1, { timeout: 30_000 });
	await page.getByText('Engine', { exact: true }).click();
	await expect(page.getByRole('meter', { name: 'Evaluation' })).toHaveCount(0);
	await page.waitForTimeout(300);
	await page.getByText('Engine', { exact: true }).click();
	await expect(page.getByRole('meter', { name: 'Evaluation' })).toHaveCount(1);
	await page.waitForTimeout(400);
	await drag(page, 'e2', 'e4');
	await expect.poll(() => pieceOn(page, 'e4')).toMatch(/white pawn/);
});

test('on a position nobody touches, the lines keep their order and the label its place', async ({
	page
}) => {
	test.setTimeout(60_000);
	await page.addInitScript(() => {
		const seen: { first: string; label: string }[] = [];
		(window as unknown as { seen: typeof seen }).seen = seen;
		const look = () => {
			const first = document.querySelector('[aria-label="Engine lines"] li .pv span')?.textContent;
			const bar = document.querySelector('[role="meter"]')?.getBoundingClientRect();
			const label = document.querySelector('[role="meter"] .label')?.getBoundingClientRect();
			if (first && bar && label)
				seen.push({
					first,
					label: [Math.round(label.left - bar.left), Math.round(label.top - bar.top)].join(',')
				});
			requestAnimationFrame(look);
		};
		requestAnimationFrame(look);
	});
	await page.goto('/analysis');
	await expect(page.getByText(/^Depth (1[6-9]|[2-9]\d)$/)).toBeVisible({ timeout: 45_000 });
	const seen = await page.evaluate(
		() => (window as unknown as { seen: { first: string; label: string }[] }).seen
	);
	const changes = (key: 'first' | 'label') =>
		seen.filter((frame, i) => i > 0 && frame[key] !== seen[i - 1]![key]).length;
	expect(seen.length).toBeGreaterThan(10);
	expect(changes('first')).toBeLessThanOrEqual(1);
	expect(changes('label')).toBe(0);
});
