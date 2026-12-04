import { expect, test, type Page } from '@playwright/test';

async function importGame(page: Page) {
	await page.goto('/more/data');
	await page.locator('input[type=file]').setInputFiles('tests/fixtures/review-game.json');
	await expect(page.getByText('Imported 1 game.')).toBeVisible();
}

test('reviews an imported game, then reuses the analysis from the games list', async ({ page }) => {
	test.setTimeout(240_000);
	// The figures, on every animation frame.
	await page.addInitScript(() => {
		const frames: string[][] = [];
		(window as unknown as { figureFrames: string[][] }).figureFrames = frames;
		const shoot = () => {
			const figures = document.querySelectorAll('.summary .accuracy, .summary .counts td');
			frames.push([...figures].map((el) => el.textContent!.trim()));
			requestAnimationFrame(shoot);
		};
		requestAnimationFrame(shoot);
	});
	await importGame(page);

	const workers: string[] = [];
	page.on('worker', (worker) => workers.push(worker.url()));
	await page.goto('/review/e2e-review-game');
	await expect(page.getByRole('status')).toContainText('Analysing');
	await expect(page.getByRole('status')).toHaveCount(0, { timeout: 180_000 });
	expect(workers.length).toBeGreaterThan(0);

	await expect(page.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(page.getByLabel('Bram accuracy')).toHaveText(/^\d+\.\d$/);
	// While the analysis ran, each figure showed a placeholder, then its final value.
	const filmed = await page.evaluate(
		() => (window as unknown as { figureFrames: string[][] }).figureFrames
	);
	const final = filmed.at(-1)!;
	const summaries = filmed.filter((texts) => texts.length === final.length);
	expect(summaries.length).toBeGreaterThan(1);
	for (const texts of summaries)
		expect(texts.map((text, i) => (text === '–' ? final[i] : text))).toEqual(final);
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

test.describe('before the analysis', () => {
	test.use({ serviceWorkers: 'block' });

	test('the graph draws nothing for the positions not analysed yet', async ({ page }) => {
		await importGame(page);
		// The engine never loads, so no position is analysed.
		await page.route('**/engine/**', () => undefined);
		await page.goto('/review/e2e-review-game');
		await expect(page.getByRole('status')).toHaveText('Analysing 0%');
		const graph = page.getByRole('slider', { name: 'Evaluation graph' });
		await expect(graph.locator('svg')).toBeVisible();
		const box = (await graph.boundingBox())!;
		// The colour painted at a point of the graph, and the black side's.
		const [painted, black] = await page.evaluate(
			([x, y]) => {
				const swatch = document.createElement('div');
				swatch.style.background = 'var(--black-side)';
				document.body.append(swatch);
				const black = getComputedStyle(swatch).backgroundColor;
				swatch.remove();
				let el: Element | null = document.elementFromPoint(x!, y!);
				while (el) {
					const style = getComputedStyle(el);
					const paint = el instanceof SVGGeometryElement ? style.fill : style.backgroundColor;
					if (paint !== 'none' && paint !== 'rgba(0, 0, 0, 0)') return [paint, black];
					el = el.parentElement;
				}
				return ['', black];
			},
			[box.x + box.width / 2, box.y + box.height / 4]
		);
		expect(painted).not.toBe(black);
	});
});
