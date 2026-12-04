import { expect, test, type Locator, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const selection = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? '');

/** Double-clicks the target, then reports and clears what that selected. */
async function selects(page: Page, target: Locator): Promise<string> {
	await target.dblclick();
	const text = await selection(page);
	await page.evaluate(() => getSelection()?.removeAllRanges());
	return text;
}

test('a double click on the chrome selects none of its text', async ({ page }) => {
	await page.goto('/more/appearance');
	const theme = page.getByRole('radiogroup', { name: 'Theme' });
	await expect(theme).toBeVisible();
	const appearance: Record<string, Locator> = {
		'a segment': theme.getByRole('radio', { name: 'Dark' }),
		'a tile': page.getByRole('radio', { name: 'Brown' }),
		"a control's label": page.locator('.row', { has: theme }).getByText('Theme', { exact: true }),
		'a heading': page.getByRole('heading', { name: 'Appearance' }).filter({ visible: true })
	};
	for (const [name, target] of Object.entries(appearance))
		expect(await selects(page, target), name).toBe('');

	await page.goto('/more/gameplay');
	const gameplay: Record<string, Locator> = {
		"a toggle's label": page.getByText('Show legal moves'),
		"a toggle's description": page.getByText('Queue moves during')
	};
	for (const [name, target] of Object.entries(gameplay))
		expect(await selects(page, target), name).toBe('');

	await page.goto('/more/data');
	expect(await selects(page, page.getByRole('button', { name: 'Export' })), 'a button').toBe('');
	await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
	await expect(page.getByText('Imported 1 game.')).toBeVisible();
	await page.goto('/play/e2e-review-game');
	const bar = page.locator('.player').filter({ hasText: 'Bram' });
	await expect(bar).toBeVisible();
	const game: Record<string, Locator> = {
		'a player bar': bar.getByText('Bram', { exact: true }),
		'a move': page.locator('.move-list button.move').first(),
		'the board': page.locator('cg-board')
	};
	for (const [name, target] of Object.entries(game))
		expect(await selects(page, target), name).toBe('');
});

test('fields and, with a mouse, prose stay selectable', async ({ page, isMobile }) => {
	await page.goto('/more/profile');
	const name = page.getByRole('textbox', { name: 'Your name' });
	await name.fill('Magnus');
	await name.selectText();
	expect(await name.evaluate((el: HTMLInputElement) => el.selectionEnd)).toBe(6);

	test.skip(isMobile, 'a touch screen selects only in fields');
	await page.goto('/');
	const prose = page.getByText('The games you finish show up here');
	const box = (await prose.boundingBox())!;
	await page.mouse.dblclick(box.x + 20, box.y + box.height / 2);
	expect(await selection(page)).not.toBe('');
});

test('a tap on a control neither waits for a double-tap zoom nor flashes grey', async ({
	page
}) => {
	await page.goto('/more/appearance');
	const segment = page
		.getByRole('radiogroup', { name: 'Theme' })
		.getByRole('radio', { name: 'Dark' });
	const style = await segment.evaluate((el) => {
		const computed = getComputedStyle(el);
		return [computed.touchAction, computed.getPropertyValue('-webkit-tap-highlight-color')];
	});
	expect(style).toEqual(['manipulation', 'rgba(0, 0, 0, 0)']);
});
