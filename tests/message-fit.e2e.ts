import { expect, test, type Locator, type Page } from '@playwright/test';
import {
	clickMove,
	importGame,
	moves,
	open,
	openReview,
	startBotGame,
	storeAnalysis
} from './app.ts';

/**
 * On a phone the message area under the board keeps a modest height, so the board is as large as
 * the screen allows. What is said there shows whole, or shows its first lines fading out with
 * Read more, which opens it whole over the foot of the board, and Show less, which closes it;
 * nothing scrolls out of sight unannounced. Measured with and without an iPhone's safe areas.
 */

/** Every board screen draws the board a game does, so the analysis board's floor is the game's. */
const PHONES = [
	{ viewport: { width: 375, height: 667 }, insets: false, floors: { game: 322, analysis: 322 } },
	{ viewport: { width: 375, height: 667 }, insets: true, floors: { game: 239, analysis: 239 } },
	{ viewport: { width: 390, height: 844 }, insets: false, floors: { game: 388, analysis: 388 } },
	{ viewport: { width: 390, height: 844 }, insets: true, floors: { game: 388, analysis: 388 } }
];

/** An iPhone's status bar over the screen and its home indicator under it. */
const INSETS =
	':root:root { --safe-top: 47px !important; --safe-bottom: 34px !important; --status-bar: 47px !important; }';

const LONG_NOTE =
	'Nxc6 takes the black queen on c6. Nothing defends it. After 21.Nxc6 bxc6 22.Rxe8+, you have won a queen for a knight and the attack goes on.';

const box = (page: Page, selector: string) =>
	page
		.locator(selector)
		.first()
		.evaluate((el) => {
			const r = el.getBoundingClientRect();
			return { top: r.top, bottom: r.bottom, height: r.height, width: r.width };
		});

/** Whether a tap anywhere in a 44 px square around the control's centre lands on it. */
function reachesFinger(control: Locator): Promise<boolean> {
	return control.evaluate((el) => {
		const r = el.getBoundingClientRect();
		const [x, y, reach] = [r.left + r.width / 2, r.top + r.height / 2, 21];
		return [
			[x, y - reach],
			[x, y + reach],
			[x - reach, y],
			[x + reach, y]
		].every(([px, py]) => {
			const hit = document.elementFromPoint(px!, py!);
			return !!hit && (hit === el || el.contains(hit));
		});
	});
}

/** What of the speaker a box lies over: a face, or the bubble that holds the words. */
function coveredBy(
	page: Page,
	over: { x: number; y: number; width: number; height: number }
): Promise<string[]> {
	return page.evaluate((o) => {
		const covered: string[] = [];
		const area = document.querySelector('[data-region="message"]')!;
		for (const [selector, name] of [
			['.face', 'face'],
			['.bubble', 'words']
		] as const)
			for (const el of area.querySelectorAll(selector)) {
				const r = el.getBoundingClientRect();
				const apart =
					r.right <= o.x || r.left >= o.x + o.width || r.bottom <= o.y || r.top >= o.y + o.height;
				if (!apart) covered.push(name);
			}
		return covered;
	}, over);
}

/**
 * What is wrong with how the message area shows what it holds: nothing when it fits whole, or
 * when it fades out with Read more, which opens all of it, `parts` included, without moving the
 * board or the controls, and Show less, which closes it.
 */
async function problemsOf(page: Page, parts: readonly string[]): Promise<string[]> {
	const area = await box(page, '[data-region="message"]');
	const said = await box(page, '[data-region="message"] .saying');
	if (said.height <= area.height + 1) return [];
	const problems: string[] = [];
	const more = page.getByRole('button', { name: 'Read more' });
	const mask = await page
		.locator('[data-region="message"] .said')
		.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage);
	if (!mask || mask === 'none') problems.push('cut short with no fade');
	if (!(await more.isVisible())) return [...problems, 'cut short with no Read more'];
	const moreBox = (await more.boundingBox())!;
	if (moreBox.y + moreBox.height > area.bottom + 0.5) problems.push('Read more out of the area');
	if (!(await reachesFinger(more))) problems.push('Read more under a finger’s size');
	for (const covered of await coveredBy(page, moreBox))
		problems.push(`Read more over the ${covered}`);
	const board = await box(page, '[data-region="board"]');
	const controls = await box(page, '[data-region="controls"]');
	await more.click();
	await page.waitForTimeout(500);
	const opened = await box(page, '[data-region="message"] .said');
	for (const part of parts) {
		const shown = await box(page, part);
		if (shown.top < opened.top - 0.5 || shown.bottom > opened.bottom + 0.5)
			problems.push(`${part} not whole when opened`);
	}
	if (opened.top < board.top) problems.push('opened over more than the board');
	if (JSON.stringify(await box(page, '[data-region="board"]')) !== JSON.stringify(board))
		problems.push('the board moved');
	if (JSON.stringify(await box(page, '[data-region="controls"]')) !== JSON.stringify(controls))
		problems.push('the controls moved');
	await page.getByRole('button', { name: 'Show less' }).click();
	await page.waitForTimeout(500);
	const closed = await box(page, '[data-region="message"] .said');
	if (Math.abs(closed.height - area.height) > 1) problems.push('did not close');
	return problems;
}

/** Puts the longest kind of note, a headline and a long explanation, in the coach's bubble. */
const lengthen = (page: Page) =>
	page.locator('.coach').evaluate((el, note) => {
		el.querySelector('.headline span')!.textContent = 'Best move.';
		let body = el.querySelector('.body');
		if (!body) {
			body = document.createElement('p');
			body.className = el.querySelector('.headline')!.className.replace('headline', 'body');
			el.querySelector('.headline')!.after(body);
		}
		body.textContent = note;
	}, LONG_NOTE);

const COACH = ['.coach .bubble', '.coach .face'];

for (const phone of PHONES)
	test.describe(`on a ${phone.viewport.width}×${phone.viewport.height} phone${phone.insets ? ' with an iPhone’s insets' : ''}`, () => {
		test.skip(({ isMobile }) => !isMobile, 'a phone');
		test.use({ viewport: phone.viewport, serviceWorkers: 'block' });

		test.beforeEach(async ({ context }) => {
			if (phone.insets)
				await context.addInitScript((css) => {
					const add = () => {
						const style = document.createElement('style');
						style.textContent = css;
						document.head.append(style);
					};
					if (document.head) add();
					else document.addEventListener('DOMContentLoaded', add);
				}, INSETS);
		});

		test('the board is as large as it was before notes could open', async ({ page }) => {
			await open(page, 'analysis');
			await expect(page.locator('cg-board')).toBeVisible();
			await page.waitForTimeout(500);
			expect((await box(page, 'cg-board')).width).toBeGreaterThanOrEqual(phone.floors.analysis);
			await startBotGame(page, 'Pip', { preset: 'Friendly' });
			await page.waitForTimeout(500);
			expect((await box(page, 'cg-board')).width).toBeGreaterThanOrEqual(phone.floors.game);
		});

		test('every note of a review shows whole or opens whole', async ({ page }) => {
			test.setTimeout(120_000);
			await importGame(page);
			await storeAnalysis(page);
			await openReview(page);
			// The summary, with no board, shows whole or opens whole too.
			await expect(page.getByText(/key moments?$/)).toBeVisible();
			await page.waitForTimeout(400);
			expect(await problemsOf(page, ['.summary', '.analysis'])).toEqual([]);
			await page.getByRole('button', { name: 'Start review' }).click();
			const next = page.getByRole('button', { name: 'Next move' });
			await expect(page.locator('.coach')).toBeVisible();
			const problems: string[] = [];
			for (let ply = 1; ; ply++) {
				await page.waitForTimeout(350);
				for (const problem of await problemsOf(page, COACH))
					problems.push(`ply ${ply}: ${problem}`);
				if (await next.isDisabled()) break;
				await next.click();
			}
			expect(problems).toEqual([]);
		});

		test('a long note in a game fades out under Read more, which opens it whole', async ({
			page
		}) => {
			await startBotGame(page, 'Pip', { colour: 'White', preset: 'Friendly' });
			// A move ends the bot's greeting; after its reply, Caissa speaks when asked for a hint.
			await clickMove(page, 'e2e4');
			await expect(moves(page)).toHaveCount(2, { timeout: 15_000 });
			await page.getByRole('button', { name: 'Hint' }).click();
			await expect(page.locator('.coach')).toBeVisible();
			await page.waitForTimeout(400);
			expect(await problemsOf(page, COACH)).toEqual([]);
			await lengthen(page);
			await page.waitForTimeout(300);
			expect(await problemsOf(page, COACH)).toEqual([]);
		});

		test('the bot’s line gives way to the coach’s note, so one note shows at a time', async ({
			page
		}) => {
			await startBotGame(page, 'Pip', { preset: 'Friendly' });
			// The bot greets as the game opens; a hint asked for then takes the area.
			const line = page.locator('[data-region="message"] .speech .bubble');
			await expect(line).toBeVisible();
			await page.getByRole('button', { name: 'Hint' }).click();
			await expect(page.locator('.coach')).toBeVisible();
			await expect(line).toBeHidden();
			await page.waitForTimeout(400);
			expect(await problemsOf(page, COACH)).toEqual([]);
		});
	});

test.describe('on a small phone, a long note', () => {
	test.skip(({ isMobile }) => !isMobile, 'a phone');
	test.use({ viewport: { width: 375, height: 667 }, serviceWorkers: 'block' });

	test('is cut short with a fade and Read more, not left to scroll', async ({ page }) => {
		await startBotGame(page, 'Pip', { preset: 'Friendly' });
		await page.getByRole('button', { name: 'Hint' }).click();
		await expect(page.locator('.coach')).toBeVisible();
		await lengthen(page);
		await expect(page.getByRole('button', { name: 'Read more' })).toBeVisible();
		expect(await problemsOf(page, COACH)).toEqual([]);
	});
});
