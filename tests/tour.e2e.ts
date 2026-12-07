import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
	botReplies,
	clickTool,
	dealt,
	drag,
	importGame,
	loadPosition,
	moves,
	open,
	openGame,
	openReview,
	openSolver,
	play,
	puzzleStage,
	seatFriends,
	settled,
	startBotGame,
	startLocalGame,
	squareAt,
	storeAnalysis,
	wrongMove
} from './app.ts';

/**
 * Photographs every screen of the app in its usual states, in the light and the dark theme,
 * into the folder `TOUR` names, as `<project>-<theme>-<step>.png`. It runs only when `TOUR`
 * is set, so a change to how the app looks can be seen whole, before and after:
 *
 *   TOUR=/tmp/tour bunx playwright test tests/tour.e2e.ts
 *
 * The phone is the installed app on an iPhone 16 Pro: a 402x812 page under an opaque status
 * bar, with the home indicator's 34 px below. `TOUR_PHONE=375x667` shoots it instead as the
 * smallest phone in use, in a browser tab with no insets.
 */
const dir = process.env.TOUR;
test.skip(!dir, 'set TOUR to the folder the screens go to');
test.setTimeout(120_000);

const INSTALLED = `:root:root { --safe-top: 0px !important; --safe-bottom: 34px !important; --status-bar: 11px !important; }`;
const [phoneWidth, phoneHeight] = (process.env.TOUR_PHONE ?? '402x812').split('x').map(Number);
const installed = !process.env.TOUR_PHONE;

for (const theme of ['light', 'dark'] as const)
	test.describe(theme, () => {
		test.use({ colorScheme: theme });
		test.beforeEach(async ({ page }, info) => {
			if (info.project.name === 'phone') {
				await page.setViewportSize({ width: phoneWidth!, height: phoneHeight! });
				if (installed)
					await page.addInitScript((css) => {
						const add = () => {
							const style = document.createElement('style');
							style.textContent = css;
							document.head.append(style);
						};
						if (document.head) add();
						else document.addEventListener('DOMContentLoaded', add);
					}, INSTALLED);
			}
		});

		const shot = async (page: Page, name: string) => {
			await settled(page);
			// Let entrances and settling figures finish.
			await page.waitForTimeout(700);
			mkdirSync(dir!, { recursive: true });
			const project = test.info().project.name;
			await page.screenshot({ path: `${dir}/${project}-${theme}-${name}.png` });
		};

		test('lists and settings', async ({ page }) => {
			await open(page, 'home');
			await shot(page, '01-home-empty');
			await importGame(page);
			await open(page, 'home');
			await shot(page, '02-home');
			await open(page, 'games');
			await shot(page, '03-games');
			await open(page, 'puzzles');
			await shot(page, '04-puzzles');
			await open(page, 'more');
			await shot(page, '05-more');
			for (const screen of [
				'appearance',
				'gameplay',
				'assists',
				'profile',
				'data',
				'about'
			] as const) {
				await open(page, screen);
				await shot(page, `06-more-${screen}`);
			}
			await open(page, 'account');
			await shot(page, '07-account');
			await open(page, 'friend');
			await expect(page.getByText('Send your friend the link below.')).toBeVisible();
			await shot(page, '08-friend');
		});

		test('a history of games and puzzles', async ({ page }) => {
			await open(page, 'data');
			await page.locator('input[type=file]').setInputFiles('tests/fixtures/home-games.json');
			await expect(page.getByText(/^Imported 10 games/)).toBeVisible();
			await open(page, 'home');
			await shot(page, '02-home-full');
			await open(page, 'games');
			await shot(page, '03-games-full');
			await open(page, 'puzzles');
			await shot(page, '04-puzzles-full');
		});

		test('months of games and puzzles, with a game and a puzzle open', async ({ page }) => {
			await open(page, 'data');
			await page.locator('input[type=file]').setInputFiles('tests/fixtures/home-history.json');
			await expect(page.getByText(/^Imported 57 games/)).toBeVisible();
			await open(page, 'home');
			await shot(page, '02-home-history');
			await open(page, 'games');
			await shot(page, '03-games-history');
			await open(page, 'puzzles');
			await shot(page, '04-puzzles-history');
			await openGame(page, 'e2e-history-open');
			await expect(moves(page).first()).toBeAttached();
			await shot(page, '13-game-resumed');
			await open(page, 'solve');
			await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true');
			await shot(page, '30-puzzle-history');
		});

		test('a game against a bot', async ({ page }) => {
			await open(page, 'play');
			await shot(page, '10-play');
			await page.getByRole('radio', { name: /^Pip\b/ }).click();
			await shot(page, '11-play-bot');
			const choose = page.getByRole('button', { name: 'Choose' });
			if (await choose.isVisible()) {
				await choose.click();
				await shot(page, '12-play-options');
			}
			await startBotGame(page, 'Pip', { time: '10 min' });
			await shot(page, '13-game-start');
			await play(page, 'e2e4');
			await botReplies(page, 1);
			await play(page, 'g1f3');
			await botReplies(page, 3);
			await shot(page, '14-game-moves');
			const knight = await squareAt(page, 'f3');
			await page.mouse.click(knight.x, knight.y);
			await shot(page, '15-game-selected');
			await page.mouse.click(knight.x, knight.y);
			await clickTool(page, 'Resign');
			await shot(page, '16-game-resign');
			await page.getByRole('dialog').getByRole('button', { name: 'Resign' }).click();
			await expect(page.getByRole('link', { name: 'Game review' }).first()).toBeVisible();
			await page.waitForTimeout(4000);
			await shot(page, '17-game-result');
		});

		test('the end of a game', async ({ page }) => {
			// Fool's mate between two people on one device: the kings' squares mark the result.
			await startLocalGame(page, { time: 'None' });
			for (const uci of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) await play(page, uci);
			await expect(page.getByRole('link', { name: 'Game review' }).first()).toBeVisible();
			await page.waitForTimeout(4000);
			await shot(page, '18-game-mate');
			await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
			await shot(page, '18-game-mate-board');
			await startBotGame(page, 'Pip', { colour: 'White' });
			await clickTool(page, 'Abort');
			await expect(page.getByRole('button', { name: 'Rematch' }).first()).toBeVisible();
			await shot(page, '19-game-aborted');
		});

		test('a game against a friend', async ({ page, browser }) => {
			await startLocalGame(page, { time: '5 min' });
			await play(page, 'e2e4');
			await play(page, 'e7e5');
			await shot(page, '18-game-local');
			const [ana] = await seatFriends(browser, { colorScheme: theme });
			await shot(ana, '19-game-online');
		});

		test('a review', async ({ page }) => {
			await importGame(page);
			await storeAnalysis(page);
			await openReview(page);
			await expect(page.getByRole('button', { name: 'Start review' })).toBeEnabled();
			await shot(page, '20-review-summary');
			await openReview(page, undefined, 'moves');
			await expect(moves(page).first()).toBeVisible();
			await shot(page, '21-review-moves');
			for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
			await shot(page, '22-review-move');
		});

		test('puzzles and analysis', async ({ page }) => {
			await openSolver(page);
			const puzzle = await dealt(page);
			await shot(page, '30-puzzle');
			await drag(page, wrongMove(puzzle.fen, puzzle.moves));
			await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
			await shot(page, '32-puzzle-wrong');
			await page.getByRole('button', { name: 'Retry' }).click();
			await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true');
			for (let i = 1; i < puzzle.moves.length; i += 2) {
				await drag(page, puzzle.moves[i]!);
				if (i + 2 >= puzzle.moves.length) break;
				await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'false');
				await expect(puzzleStage(page)).toHaveAttribute('data-ready', 'true');
				if (i === 1) await shot(page, '33-puzzle-right');
			}
			await expect(page.getByRole('button', { name: 'Next puzzle' })).toBeVisible();
			await shot(page, '34-puzzle-solved');
			await open(page, 'analysis');
			await clickTool(page, 'Load');
			await page
				.getByRole('dialog', { name: 'Load a position' })
				.getByLabel('PGN or FEN')
				.fill('1. e4 e5 2. Nf3');
			await shot(page, '35-analysis-load');
			await loadPosition(
				page,
				'1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O'
			);
			await page.waitForTimeout(3000);
			await shot(page, '31-analysis');
		});
	});
