import { expect, test } from '@playwright/test';

test('reviews an imported game, then reuses the analysis from the games list', async ({ page }) => {
	test.setTimeout(240_000);
	await page.goto('/settings');
	await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
	await expect(page.getByText('Imported 1 game.')).toBeVisible();

	const workers: string[] = [];
	page.on('worker', (worker) => workers.push(worker.url()));
	await page.goto('/review/e2e-review-game');
	await expect(page.getByRole('status')).toContainText('Analysing');
	await expect(page.getByRole('status')).toHaveCount(0, { timeout: 180_000 });
	expect(workers.length).toBeGreaterThan(0);

	await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(page.getByLabel('Bram accuracy')).toHaveText(/^\d+\.\d$/);
	const graph = page.getByRole('slider', { name: 'Evaluation graph' });
	await expect(graph.locator('path')).toHaveAttribute('d', /^M0,[\d.]+ L/);

	await page.getByRole('button', { name: 'Start review' }).click();
	const coach = page.locator('[aria-live="polite"]');
	const first = (await coach.innerText()).trim();
	await page.getByRole('button', { name: 'Next mistake' }).click();
	await expect(coach).not.toHaveText(first);
	const mistake = (await coach.innerText()).trim();
	await page.getByRole('button', { name: 'Next move' }).click();
	await expect(coach).not.toHaveText(mistake);

	workers.length = 0;
	await page.goto('/games');
	await expect(page.getByTitle('Your accuracy')).toHaveText(/^\d+\.\d$/);
	await page.getByRole('link', { name: 'Review', exact: true }).click();
	await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(page.getByRole('status')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Start review' })).toBeEnabled();
	expect(workers).toEqual([]);

	await page.reload();
	await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	expect(workers).toEqual([]);
});
