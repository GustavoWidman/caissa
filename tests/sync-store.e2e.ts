import { expect, test } from '@playwright/test';
import { dealt, drag, moves, openSolver, puzzleStage, startBotGame, storedAll } from './app.ts';

interface RecordSync {
	key: string;
	rev: number | null;
	change: number;
	pushed: number;
}

test.use({ serviceWorkers: 'block' });

test('a game played and a puzzle solved wait to sync', async ({ page }) => {
	await startBotGame(page, 'Pip', { preset: 'Challenge' });
	const gameId = new URL(page.url()).pathname.split('/').pop()!;
	await drag(page, 'g1f3');
	await expect(moves(page)).not.toHaveCount(0);

	await openSolver(page);
	const puzzle = await dealt(page);
	const puzzleId = puzzle.id;
	const stage = puzzleStage(page);
	for (let i = 1; i < puzzle.moves.length; i += 2) {
		await drag(page, puzzle.moves[i]!);
		if (i + 2 >= puzzle.moves.length) break;
		await expect(stage).toHaveAttribute('data-ready', 'false');
		await expect(stage).toHaveAttribute('data-ready', 'true');
	}
	await expect(page.getByText('Solved!')).toBeVisible();

	await expect
		.poll(async () => {
			const states = await storedAll<RecordSync>(page, 'sync');
			const pending = (key: string) =>
				states.some((s) => s.key === key && s.rev === null && s.change > s.pushed);
			return [pending(`game:${gameId}`), pending(`puzzle:${puzzleId}`)];
		})
		.toEqual([true, true]);
});
