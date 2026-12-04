import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/** Each shipped puzzle's moves by id, read from the shards the build serves. */
const SOLUTIONS = new Map<string, string[]>();
for (const file of readdirSync('static/lichess-puzzles').filter((f) => f.endsWith('.json'))) {
	const { puzzles } = JSON.parse(readFileSync(`static/lichess-puzzles/${file}`, 'utf8')) as {
		puzzles: [string, string, string][];
	};
	for (const [id, , moves] of puzzles) SOLUTIONS.set(id, moves.split(' '));
}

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

async function drag(page: Page, uci: string) {
	const main = page.getByRole('main');
	const box = (await main.locator('cg-board').boundingBox())!;
	const black = await main.locator('.cg-wrap.orientation-black').count();
	const size = box.width / 8;
	const at = (square: string) => {
		const file = square.charCodeAt(0) - 97;
		const rank = Number(square[1]) - 1;
		const [x, y] = black ? [7 - file, rank] : [file, 7 - rank];
		return { x: box.x + (x + 0.5) * size, y: box.y + (y + 0.5) * size };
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
	const piece = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[uci[4] ?? ''];
	if (piece) await page.getByRole('dialog', { name: 'Promote to' }).getByLabel(piece).click();
}

test.use({ serviceWorkers: 'block' });

test('a game played and a puzzle solved wait to sync', async ({ page }) => {
	await page.goto('/play');
	await page.getByRole('radio', { name: /^Pip\b/ }).click();
	const choose = page.getByRole('button', { name: 'Choose' });
	if (await choose.isVisible()) await choose.click();
	await page.getByRole('radio', { name: 'Challenge' }).click();
	await page.getByRole('button', { name: 'Play Pip' }).click();
	await expect(page).toHaveURL(/\/play\/[^/]+$/);
	await expect(page.locator('html')).not.toHaveAttribute('data-navigation');
	const gameId = new URL(page.url()).pathname.split('/').pop()!;
	await drag(page, 'g1f3');
	await expect(page.locator('.move-list button.move')).not.toHaveCount(0);

	await page.goto('/puzzles/solve');
	const stage = page.locator('[data-puzzle][data-ready]');
	await expect(stage).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
	const puzzleId = (await stage.getAttribute('data-puzzle'))!;
	const moves = SOLUTIONS.get(puzzleId)!;
	for (let i = 1; i < moves.length; i += 2) {
		await drag(page, moves[i]!);
		if (i + 2 >= moves.length) break;
		await expect(stage).toHaveAttribute('data-ready', 'false');
		await expect(stage).toHaveAttribute('data-ready', 'true');
	}
	await expect(page.getByText('Solved!')).toBeVisible();

	await expect
		.poll(async () => {
			const states = await syncStates(page);
			const pending = (key: string) =>
				states.some((s) => s.key === key && s.rev === null && s.change > s.pushed);
			return [pending(`game:${gameId}`), pending(`puzzle:${puzzleId}`)];
		})
		.toEqual([true, true]);
});
