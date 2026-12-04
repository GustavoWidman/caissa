import { expect, test, type Page } from '@playwright/test';

const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3'];

test.use({ serviceWorkers: 'block' });

async function startAgainst(page: Page, bot: string, time = 'None') {
	await page.goto('/play');
	await page.getByRole('radio', { name: new RegExp(`^${bot}\\b`) }).click();
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: 'Challenge' }).click();
	await page.getByRole('radio', { name: 'White', exact: true }).click();
	await page
		.getByRole('radiogroup', { name: 'Time' })
		.getByRole('radio', { name: time, exact: true })
		.click();
	await page.getByRole('button', { name: `Play ${bot}` }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('cg-board')).toBeVisible();
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
}

const moveCount = (page: Page) => page.locator('.move-list button.move').count();

async function point(page: Page, square: string) {
	const box = (await page.locator('cg-board').boundingBox())!;
	const black = await page.locator('.cg-wrap.orientation-black').count();
	const size = box.width / 8;
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	const [x, y] = black ? [7 - file, rank] : [file, 7 - rank];
	return { x: box.x + (x + 0.5) * size, y: box.y + (y + 0.5) * size };
}

async function drag(page: Page, uci: string) {
	const a = await point(page, uci.slice(0, 2));
	const b = await point(page, uci.slice(2, 4));
	await page.mouse.move(a.x, a.y);
	await page.mouse.down();
	for (let i = 1; i <= 8; i++) {
		await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
		await page.waitForTimeout(16);
	}
	await page.mouse.up();
}

async function playOne(page: Page, plan: readonly string[], from: number): Promise<number> {
	const before = await moveCount(page);
	for (let i = from; i < plan.length; i++) {
		await drag(page, plan[i]!);
		const moved = await expect
			.poll(() => moveCount(page), { timeout: 1_000 })
			.toBeGreaterThan(before)
			.then(() => true)
			.catch(() => false);
		if (moved) return i + 1;
	}
	throw new Error('no move in the plan was legal');
}

async function botReplies(page: Page, after: number) {
	await expect.poll(() => moveCount(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(after + 1);
}

/** Plays `rounds` moves of the shuffle, each answered by the bot. */
async function shuffle(page: Page, rounds: number) {
	let next = 0;
	for (let i = 0; i < rounds; i++) {
		next = await playOne(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moveCount(page));
	}
}

/** Starts recording `probe`'s answer on every animation frame; `stop` hands the answers over. */
async function film<T>(page: Page, probe: () => T) {
	await page.evaluate((src) => {
		const read = new Function(`return (${src})()`) as () => unknown;
		const frames: unknown[] = [];
		(window as unknown as { film: unknown[] }).film = frames;
		const shoot = () => {
			frames.push(read());
			if ((window as unknown as { film: unknown[] }).film === frames) requestAnimationFrame(shoot);
		};
		requestAnimationFrame(shoot);
	}, probe.toString());
	return () =>
		page.evaluate(() => {
			const w = window as unknown as { film: unknown[] | null };
			const frames = w.film ?? [];
			w.film = null;
			return frames as T[];
		});
}

/** WCAG contrast between two `rgb()` colours. */
function contrast(a: string, b: string): number {
	const lum = (rgb: string) => {
		const [r, g, b] = rgb
			.match(/\d+(\.\d+)?/g)!
			.slice(0, 3)
			.map(Number) as [number, number, number];
		const lin = (c: number) =>
			c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
		return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
	};
	const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
}

test('a clock’s digits stay readable on every frame as the turn passes', async ({ page }) => {
	await startAgainst(page, 'Pip', '5 min');
	const stop = await film(page, () =>
		[...document.querySelectorAll<HTMLElement>('[role=timer]')]
			.filter((el) => el.offsetParent)
			.map((el) => {
				const style = getComputedStyle(el);
				return [style.color, style.backgroundColor];
			})
	);
	await playOne(page, KNIGHT_SHUFFLE, 0);
	await botReplies(page, 1);
	await page.waitForTimeout(500);
	const frames = await stop();
	expect(frames.length).toBeGreaterThan(10);
	const worst = Math.min(...frames.flat().map(([text, face]) => contrast(text!, face!)));
	expect(worst).toBeGreaterThan(3);
});
