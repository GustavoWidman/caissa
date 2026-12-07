import { expect, test, type Page } from '@playwright/test';
import {
	importGame,
	open,
	openReview,
	openSolver,
	playQuietly,
	puzzleStage,
	settled,
	startBotGame,
	storeAnalysis
} from './app.ts';

/**
 * Every screen built round a board draws the same board in the same place, so going from a game
 * to its review, a puzzle or the analysis board never moves it on a wider screen. On a phone a
 * game's voices stand over its board, which therefore sits lower than on the other three, which
 * share one place.
 */

test.use({ serviceWorkers: 'block' });

/**
 * Home screen iPhones below an opaque status bar: the page starts under the bar, with a band of
 * its own at the top to tint it, and ends over the home indicator, where a phone has one.
 */
const PHONES = [
	{ width: 393, height: 793, homeIndicator: 34 },
	{ width: 402, height: 812, homeIndicator: 34 },
	{ width: 390, height: 797, homeIndicator: 34 },
	{ width: 430, height: 873, homeIndicator: 34 },
	{ width: 375, height: 647, homeIndicator: 0 }
] as const;

const DESKTOPS = [
	{ width: 1440, height: 900 },
	{ width: 1280, height: 800 },
	{ width: 1024, height: 768 }
] as const;

type Box = { x: number; y: number; width: number; height: number };

const boardBox = async (page: Page): Promise<Box> => {
	await page.waitForTimeout(600);
	const box = (await page.locator('[data-region="board"]').boundingBox())!;
	return {
		x: Math.round(box.x),
		y: Math.round(box.y),
		width: Math.round(box.width),
		height: Math.round(box.height)
	};
};

/** The board's box on a review, a game, a puzzle and the analysis board, by screen. */
async function boards(page: Page): Promise<Record<'review' | 'game' | 'puzzle' | 'analysis', Box>> {
	await importGame(page);
	await storeAnalysis(page);
	await openReview(page, undefined, 'moves');
	await settled(page);
	const review = await boardBox(page);
	await startBotGame(page, 'Pip', { preset: 'Challenge', colour: 'White', time: 'None' });
	await playQuietly(page, 1);
	const game = await boardBox(page);
	await openSolver(page);
	await expect(puzzleStage(page)).toBeVisible({ timeout: 20_000 });
	const puzzle = await boardBox(page);
	await open(page, 'analysis');
	await settled(page);
	const analysis = await boardBox(page);
	return { review, game, puzzle, analysis };
}

for (const phone of PHONES)
	test(`on a ${phone.width}x${phone.height} home screen iPhone, every board screen but a game draws the same board in the same place`, async ({
		page,
		isMobile
	}) => {
		test.skip(!isMobile, 'a phone’s layout');
		test.setTimeout(180_000);
		await page.setViewportSize({ width: phone.width, height: phone.height });
		await page.addInitScript((css) => {
			const add = () => {
				const style = document.createElement('style');
				style.textContent = css;
				document.head.append(style);
			};
			if (document.head) add();
			else document.addEventListener('DOMContentLoaded', add);
		}, `:root:root { --safe-top: 0px !important; --safe-bottom: ${phone.homeIndicator}px !important; --status-bar: 11px !important; }`);
		const { game, ...others } = await boards(page);
		const { review } = others;
		for (const [screen, box] of Object.entries(others)) expect(box, screen).toEqual(review);
		// A phone tall enough for one keeps the board as wide as the screen.
		if (phone.height >= 780) expect(review.width).toBe(phone.width);

		// A game's voices speak over its board, so on a phone its board stands lower than the
		// others', centred the same, and at least as large: as wide as the screen on a tall one.
		expect(game.y).toBeGreaterThan(review.y);
		expect(game.x + game.width / 2).toBeCloseTo(review.x + review.width / 2, 0);
		expect(game.width).toBeGreaterThanOrEqual(review.width);
		if (phone.height >= 780) expect(game.width).toBe(phone.width);

		// The review's graph stands in the row over the board, tall enough to read and pick a move on.
		await openReview(page, undefined, 'moves');
		await settled(page);
		const graph = page.locator('[data-region="top"] [role="slider"]');
		await expect(graph).toBeVisible();
		expect((await graph.boundingBox())!.height).toBeGreaterThanOrEqual(40);
	});

for (const desktop of DESKTOPS)
	test(`at ${desktop.width}x${desktop.height}, every board screen draws the same board in the same place`, async ({
		page,
		isMobile
	}) => {
		test.skip(isMobile, 'a wider screen’s layout');
		test.setTimeout(180_000);
		await page.setViewportSize(desktop);
		const seen = await boards(page);
		for (const [screen, box] of Object.entries(seen)) expect(box, screen).toEqual(seen.review);
	});
