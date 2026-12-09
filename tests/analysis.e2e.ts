import { expect, test, type Locator, type Page } from '@playwright/test';
import { clickMove, clickTool, drag, loadPosition, open, starveEngines } from './app.ts';

/**
 * The engine's switch: in the card beside a wider board, and in the nav bar over the analysis
 * tab's board on a phone, where the tab bar stands in the toolbar's place.
 */
const engineSwitch = (page: Page) =>
	page
		.getByText('Engine', { exact: true })
		.or(page.getByRole('button', { name: /^Turn the engine (on|off)$/ }));

/**
 * The whole tree of moves: in the card beside a wider board, and on a phone in a sheet from More,
 * which `run` is given open, and which closes after.
 */
async function inTree(page: Page, run: (tree: Locator) => Promise<void>) {
	const tree = page.locator('.tree').filter({ visible: true });
	const phone = (await tree.count()) === 0;
	if (phone) await clickTool(page, 'Moves');
	await run(tree);
	if (phone) {
		await page.keyboard.press('Escape');
		await expect(page.locator('dialog[open]')).toHaveCount(0);
	}
}

test('steps through a pasted PGN, shows engine lines and branches a variation', async ({
	page
}) => {
	await loadPosition(page, '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *');

	await inTree(page, (tree) => expect(tree.getByRole('button', { name: 'a6' })).toBeVisible());
	// The line's moves, under a phone's board as in the tree.
	const moves = page.locator('[data-region="strip"] .move-list, .tree').filter({ visible: true });
	for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next move' }).click();
	await expect(moves.getByRole('button', { name: 'e5' })).toHaveClass(/current/);
	await expect(page.getByTitle("C20 King's Pawn Game")).toBeVisible();

	await expect(page.getByText(/^Depth \d+$/)).toBeVisible({ timeout: 30_000 });
	await expect(page.getByRole('list').filter({ hasText: /\d\. / }).first()).toBeVisible();

	await clickMove(page, 'd2d4');
	await inTree(page, async (tree) => {
		await expect(tree.locator('.variation').getByRole('button', { name: 'd4' })).toHaveClass(
			/current/
		);
		await expect(tree.getByRole('button', { name: 'Nf3' })).toBeVisible();
	});
	await expect(page.getByTitle('C20 Center Game')).toBeVisible();
});

test('places the eval bar above the board on a phone and beside it on a desktop, and the board stays put without it', async ({
	page
}, testInfo) => {
	await open(page, 'analysis');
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

	await engineSwitch(page).click();
	await expect(bar).toHaveCount(0);
	expect(await board.boundingBox()).toEqual(b);
});

test('arrows and square highlights drawn by hand, with the mouse or by tapping', async ({
	page
}) => {
	await open(page, 'analysis');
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

	await clickTool(page, 'Draw arrows');
	// On a phone the choice is in More, whose sheet takes taps until it is gone.
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	await clickMove(page, 'd2d4');
	await expect(arrows).toHaveCount(2);
	await clickMove(page, 'd2d4');
	await expect(arrows).toHaveCount(1);
});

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
	await open(page, 'analysis', { fen: '8/4P1k1/8/8/8/8/6K1/8 w - - 0 1' });
	await expect(page.getByRole('meter', { name: 'Evaluation' })).toHaveAttribute(
		'aria-valuetext',
		/\d/,
		{ timeout: 30_000 }
	);
	await clickMove(page, 'e7e8');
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
	await open(page, 'analysis');
	await expect(page.getByRole('meter', { name: 'Evaluation' })).toHaveCount(1, { timeout: 30_000 });
	await engineSwitch(page).click();
	await expect(page.getByRole('meter', { name: 'Evaluation' })).toHaveCount(0);
	await page.waitForTimeout(300);
	await engineSwitch(page).click();
	await expect(page.getByRole('meter', { name: 'Evaluation' })).toHaveCount(1);
	await page.waitForTimeout(400);
	await drag(page, 'e2e4');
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
	await open(page, 'analysis');
	await expect(page.getByText(/^Depth (1[6-9]|[2-9]\d)$/)).toBeVisible({ timeout: 45_000 });
	const seen = await page.evaluate(
		() => (window as unknown as { seen: { first: string; label: string }[] }).seen
	);
	const changes = (key: 'first' | 'label') =>
		seen.filter((frame, i) => i > 0 && frame[key] !== seen[i - 1]![key]).length;
	expect(seen.length).toBeGreaterThan(10);
	expect(changes('first')).toBeLessThanOrEqual(1);
	expect(changes('label')).toBe(0);
	// The bar and the line on top read one value.
	const [top, bar] = await page.evaluate(() => [
		document.querySelector('[aria-label="Engine lines"] li .score')?.textContent?.trim(),
		document.querySelector('[role="meter"]')?.getAttribute('aria-valuetext')
	]);
	expect(bar).toBe(top!.replace(/^\+/, ''));
});

/** WCAG contrast between two `rgb()` colours. */
function contrast(a: string, b: string): number {
	const lum = (rgb: string) => {
		const [r, g, b] = rgb
			.match(/[\d.]+/g)!
			.slice(0, 3)
			.map(Number) as [number, number, number];
		const lin = (c: number) =>
			c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
		return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
	};
	const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
}

/** Positions whose evaluations run from even to mate either way, long labels included. */
const LEADS = [
	{ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', label: /^\d\.\d$/ },
	{ fen: 'r5k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1', label: /^−/ },
	{ fen: 'r5k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1', label: /^−/, orientation: 'black' },
	{ fen: '6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1', label: /^[^−]/ },
	{ fen: '6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1', label: /^[^−]/, orientation: 'black' },
	{ fen: 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1', label: /^−M1$/ },
	{ fen: '6k1/8/8/8/8/8/5PPP/r5K1 w - - 0 1', label: /^0-1$/ }
];

test('the eval label reads whole over the leading side’s fill, at any value', async ({ page }) => {
	test.setTimeout(90_000);
	for (const { fen, label, orientation } of LEADS) {
		await page.goto(
			`/analysis?${new URLSearchParams({ fen, ...(orientation ? { orientation } : {}) })}`
		);
		const bar = page.getByRole('meter', { name: 'Evaluation' });
		await expect(bar).toHaveAttribute('aria-valuetext', label, { timeout: 30_000 });
		await page.waitForTimeout(700);
		const seen = await bar.evaluate((el) => {
			const text = el.querySelector<HTMLElement>('.label')!;
			const white = el.querySelector<HTMLElement>('.white')!;
			const range = document.createRange();
			range.selectNodeContents(text);
			return {
				bar: el.getBoundingClientRect().toJSON() as DOMRect,
				white: white.getBoundingClientRect().toJSON() as DOMRect,
				glyphs: [...range.getClientRects()].map((r) => r.toJSON() as DOMRect),
				text: getComputedStyle(text).color,
				whiteFill: getComputedStyle(white).backgroundColor,
				blackFill: getComputedStyle(el).backgroundColor,
				whiteLeads: Number(el.getAttribute('aria-valuenow')) >= 50
			};
		});
		expect(seen.glyphs.length).toBeGreaterThan(0);
		const within = (glyph: DOMRect, box: DOMRect) =>
			glyph.left >= box.left - 0.5 &&
			glyph.right <= box.right + 0.5 &&
			glyph.top >= box.top - 0.5 &&
			glyph.bottom <= box.bottom + 0.5;
		const apart = (glyph: DOMRect, box: DOMRect) =>
			glyph.right <= box.left + 0.5 ||
			glyph.left >= box.right - 0.5 ||
			glyph.bottom <= box.top + 0.5 ||
			glyph.top >= box.bottom - 0.5;
		for (const glyph of seen.glyphs) {
			expect(within(glyph, seen.bar)).toBe(true);
			expect(seen.whiteLeads ? within(glyph, seen.white) : apart(glyph, seen.white)).toBe(true);
		}
		const backing = seen.whiteLeads ? seen.whiteFill : seen.blackFill;
		expect(contrast(seen.text, backing)).toBeGreaterThanOrEqual(3);
	}
});

test.describe('an engine that cannot start', () => {
	test.use({ serviceWorkers: 'block' });

	test('says so, and starts once the engine is turned off and on', async ({ page, context }) => {
		const engines = await starveEngines(context);
		await open(page, 'analysis');
		await expect(page.getByText('Engine didn’t start')).toBeVisible();
		engines.mend();
		await engineSwitch(page).click();
		await expect(page.getByText('Engine didn’t start')).toHaveCount(0);
		await engineSwitch(page).click();
		await expect(page.getByText(/^Depth \d+$/)).toBeVisible({ timeout: 30_000 });
	});
});
