import { expect, test, type Page } from '@playwright/test';
import {
	botReplies,
	clickTool,
	moves,
	playFromPlan,
	playQuietly,
	resign,
	settled,
	starveEngines,
	startBotGame
} from './app.ts';

const KNIGHT_SHUFFLE = ['g1f3', 'b1c3', 'f3g1', 'c3b1', 'g1f3', 'b1c3'];

test.use({ serviceWorkers: 'block' });

/** A rated game against `bot` as White with no clock, or the clock `time` names. */
const startAgainst = (page: Page, bot: string, time = 'None') =>
	startBotGame(page, bot, { preset: 'Challenge', colour: 'White', time });

/** Plays `rounds` moves of the shuffle, each answered by the bot. */
async function shuffle(page: Page, rounds: number) {
	let next = 0;
	for (let i = 0; i < rounds; i++) {
		next = await playFromPlan(page, KNIGHT_SHUFFLE, next);
		await botReplies(page, await moves(page).count());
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
	await playFromPlan(page, KNIGHT_SHUFFLE, 0);
	await botReplies(page, 1);
	await page.waitForTimeout(500);
	const frames = await stop();
	expect(frames.length).toBeGreaterThan(10);
	const worst = Math.min(...frames.flat().map(([text, face]) => contrast(text!, face!)));
	expect(worst).toBeGreaterThan(3);
});

test('a rematch fades into a new game with colours swapped, and the bot greets it as a rematch', async ({
	page
}) => {
	await startAgainst(page, 'Pip');
	await expect(page.getByText('Hi! Which one is the horse again?').first()).toBeVisible();
	await shuffle(page, 1);
	await resign(page);
	const card = page.getByRole('dialog', { name: 'Pip won' });
	const finished = page.url();
	const stop = await film(page, () => document.documentElement.dataset.navigation ?? '');
	await card.getByRole('button', { name: 'Rematch' }).click();
	await expect(page).not.toHaveURL(finished);
	await settled(page);
	expect(new Set(await stop())).toContain('fade');
	await expect(page.locator('.cg-wrap.orientation-black')).toBeVisible();
	await expect(page.getByText('Back for more?').first()).toBeVisible();
	await expect(page.getByText('Hi! Which one is the horse again?')).toHaveCount(0);
});

test('Resign asks by its button, and the result dims in once it is confirmed', async ({ page }) => {
	await startAgainst(page, 'Pip');
	await shuffle(page, 1);
	await clickTool(page, 'Resign');
	const question = page.getByRole('dialog', { name: 'Resign this game?' });
	await expect(question).toBeVisible();
	await page.waitForTimeout(400);
	// The question stands over the button that asked it, the board in sight around it.
	const asked = (await page
		.locator('[data-region="controls"]')
		.getByRole('button', { name: 'Resign' })
		.boundingBox())!;
	const box = (await question.boundingBox())!;
	expect(box.y + box.height).toBeLessThanOrEqual(asked.y + 1);
	expect(box.x).toBeLessThan(asked.x + asked.width);
	expect(box.x + box.width).toBeGreaterThan(asked.x);
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	// How much the open dialogs' backdrops dim the page together, 1 for one at full strength.
	const stop = await film(page, () => {
		const clear = [...document.querySelectorAll('dialog[open]')].reduce(
			(left, dialog) => left * (1 - Number(getComputedStyle(dialog, '::backdrop').opacity)),
			1
		);
		return 1 - clear;
	});
	await question.getByRole('button', { name: 'Resign' }).click();
	await expect(page.getByRole('dialog', { name: 'Pip won' })).toBeVisible();
	await page.waitForTimeout(600);
	const dims = await stop();
	expect(dims.at(-1)).toBeGreaterThan(0.99);
	// The page only ever darkens on its way to the result: no frame lets it flash back.
	for (let i = 1; i < dims.length; i++)
		expect(dims[i]!).toBeGreaterThanOrEqual(dims[i - 1]! - 0.01);
});

test('a short game is summed up as well, and its choices show once', async ({ page }) => {
	test.setTimeout(120_000);
	await startAgainst(page, 'Pip');
	await shuffle(page, 2);
	await resign(page);
	const card = page.getByRole('dialog', { name: 'Pip won' });
	await expect(card.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/, { timeout: 60_000 });
	await expect(card.getByLabel('Pip accuracy')).toHaveText(/^\d+\.\d$/);
	await expect(card.getByRole('rowheader', { name: 'Game rating' })).toBeVisible();

	// The card's choices are the only ones while it is open, and pass to the controls as it closes.
	await expect(page.getByRole('link', { name: 'Game review' })).toHaveCount(1);
	await expect(page.getByRole('button', { name: 'Rematch' })).toHaveCount(1);
	await expect(page.getByRole('link', { name: 'New bot' })).toHaveCount(1);
	await card.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	const controls = page.locator('[data-region="controls"]');
	await expect(controls.getByRole('link', { name: 'Game review' })).toBeVisible();
	await expect(controls.getByRole('button', { name: 'Rematch' })).toBeVisible();
	await expect(controls.getByRole('link', { name: 'New bot' })).toBeVisible();
});

test('the first rated game sets the rating, and the next one changes it', async ({ page }) => {
	await startAgainst(page, 'Pip');
	await shuffle(page, 2);
	await resign(page);
	let card = page.getByRole('dialog', { name: 'Pip won' });
	const you = card.getByRole('columnheader', { name: /^You/ });
	// Before any rated game there is no rating to change, only the starting guess.
	await expect(you.getByLabel('First rating')).toBeVisible();
	await expect(you).toHaveText(/^\s*You\s*\d+\s*First rating$/);
	await expect(card.getByLabel(/^Rating change/)).toHaveCount(0);

	await startAgainst(page, 'Pip');
	await shuffle(page, 2);
	await resign(page);
	card = page.getByRole('dialog', { name: 'Pip won' });
	await expect(card.getByLabel(/^Rating change −\d+$/)).toBeVisible();
	await expect(card.getByLabel('First rating')).toHaveCount(0);
});

test('a card whose analysis cannot run says so, and a retry runs it', async ({ page, context }) => {
	test.setTimeout(120_000);
	await startAgainst(page, 'Pip');
	await shuffle(page, 2);
	const engines = await starveEngines(context);
	await resign(page);
	const card = page.getByRole('dialog', { name: 'Pip won' });
	await expect(card.getByText('Analysis failed')).toBeVisible();
	await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'false');
	engines.mend();
	await card.getByRole('button', { name: 'Try again' }).click();
	await expect(card.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/, { timeout: 60_000 });
	await expect(card.getByText('Analysis failed')).toHaveCount(0);
});

test.describe('the result card on a phone', () => {
	test.skip(({ isMobile }) => !isMobile, 'a phone shows the card as a sheet');
	test.setTimeout(180_000);

	/** The card's content fits it, and every choice lies whole between the safe areas. */
	async function expectFits(page: Page) {
		const card = page.getByRole('dialog', { name: 'Pip won' });
		const [scroll, client] = await card
			.locator('.body')
			.evaluate((body) => [body.scrollHeight, body.clientHeight]);
		expect(scroll).toBeLessThanOrEqual(client + 1);
		const { height } = page.viewportSize()!;
		for (const name of ['Game review', 'Rematch', 'New bot']) {
			const box = (await card
				.getByRole(name === 'Rematch' ? 'button' : 'link', { name })
				.boundingBox())!;
			expect(box.y, name).toBeGreaterThanOrEqual(47);
			expect(box.y + box.height, name).toBeLessThanOrEqual(height - 34);
		}
	}

	test('fits a small phone and a large one, while the analysis runs and after', async ({
		page
	}) => {
		await startAgainst(page, 'Pip');
		// An iPhone's status bar and home indicator.
		await page.addStyleTag({ content: ':root { --safe-top: 47px; --safe-bottom: 34px; }' });
		await playQuietly(page, 10);
		await page.setViewportSize({ width: 375, height: 667 });
		await resign(page);
		const card = page.getByRole('dialog', { name: 'Pip won' });
		await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'true');
		await page.waitForTimeout(600);
		await expectFits(page);
		await expect(card.getByRole('table')).toHaveAttribute('aria-busy', 'false', {
			timeout: 60_000
		});
		await expect(card.getByLabel('You accuracy')).toHaveText(/^\d+\.\d$/);
		await page.waitForTimeout(600);
		await expectFits(page);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.waitForTimeout(300);
		await expectFits(page);
	});
});

test('the move strip fills the row between its arrows and keeps the move on the board in its middle', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'the moves stand in a strip under the board on a phone');
	test.setTimeout(120_000);
	await startAgainst(page, 'Pip');
	const row = page.locator('[data-region="strip"]');
	const strip = row.locator('.move-list');
	const hidden = (end: 'start' | 'end') =>
		strip.evaluate((el, end) => getComputedStyle(el).getPropertyValue(`--hidden-${end}`), end);
	for (let i = 0; i < 8; i++) {
		await playQuietly(page, 1);
		await page.waitForTimeout(900);
		const across = (await row.boundingBox())!;
		const prev = (await row.getByRole('button', { name: 'Previous move' }).boundingBox())!;
		const next = (await row.getByRole('button', { name: 'Next move' }).boundingBox())!;
		const box = (await strip.boundingBox())!;
		// The arrows stand at the screen's side gutter, as every block of a game but the board does.
		expect(prev.x - across.x).toBeLessThanOrEqual(16.5);
		expect(across.x + across.width - (next.x + next.width)).toBeLessThanOrEqual(16.5);
		expect(box.x).toBeCloseTo(prev.x + prev.width, 0);
		expect(box.x + box.width).toBeCloseTo(next.x, 0);
		const move = (await strip.locator('button.move.current').boundingBox())!;
		expect(Math.abs(move.x + move.width / 2 - (box.x + box.width / 2))).toBeLessThan(2);
		// The last move is the one on the board, so nothing runs on past the strip's end to fade.
		expect(await hidden('end')).toBe('0px');
		if (i === 0) expect(await hidden('start')).toBe('0px');
	}
	expect(parseFloat(await hidden('start'))).toBeGreaterThan(0);
});

test('the move strip shows the move on the board whole, clear of its faded edges', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'the moves stand in a strip under the board on a phone');
	test.setTimeout(120_000);
	await startAgainst(page, 'Pip');
	const strip = page.locator('[data-region="strip"] .move-list');
	let fade = 0;
	for (let i = 0; i < 8; i++) {
		await playQuietly(page, 1);
		await page.waitForTimeout(800);
		if (!fade) {
			fade = await strip.evaluate((el) =>
				parseFloat(getComputedStyle(el).getPropertyValue('--edge-fade'))
			);
			// A game's strip fades by more than other rows, so a move cut by an end fades out whole.
			expect(fade).toBe(40);
		}
		const box = (await strip.boundingBox())!;
		const move = (await strip.locator('button.move.current').boundingBox())!;
		// An end fades only by as much as the moves run on past it.
		const { start, end } = await strip.evaluate((el) => ({
			start: el.scrollLeft,
			end: el.scrollWidth - el.clientWidth - el.scrollLeft
		}));
		expect(move.x).toBeGreaterThanOrEqual(box.x + Math.min(start, fade) - 1);
		expect(move.x + move.width).toBeLessThanOrEqual(box.x + box.width - Math.min(end, fade) + 1);
	}
	// The strip scrolls once the moves outgrow it, and fades rather than slices at the start.
	const scrolled = await strip.evaluate((el) => ({
		over: el.scrollWidth > el.clientWidth,
		hidden: getComputedStyle(el).getPropertyValue('--hidden-start'),
		mask: getComputedStyle(el).maskImage
	}));
	expect(scrolled.over).toBe(true);
	expect(parseFloat(scrolled.hidden)).toBeGreaterThan(fade);
	expect(scrolled.mask).toContain('gradient');
});

test('the game screen holds its title, says the bot’s line over the board, and steps back clear of it', async ({
	page,
	isMobile
}) => {
	await startAgainst(page, 'Pip');
	const greeting = page.getByText('Hi! Which one is the horse again?');
	await expect(greeting).toBeVisible();
	// The bot speaks over the board on a phone, and at the head of the card beside it on a wider screen.
	const said = (await greeting.boundingBox())!;
	const area = (await page
		.locator(isMobile ? '[data-region="speech"]' : '[data-region="message"]')
		.boundingBox())!;
	const square = (await page.locator('[data-region="board"]').boundingBox())!;
	expect(said.y).toBeGreaterThanOrEqual(area.y);
	expect(said.y + said.height).toBeLessThanOrEqual(area.y + area.height + 0.5);
	if (isMobile) expect(said.y + said.height).toBeLessThanOrEqual(square.y);
	else expect(said.x).toBeGreaterThanOrEqual(square.x + square.width);
	if (!isMobile) await expect(page.getByText('No moves yet')).toHaveCount(0);

	const title = page.locator('.navbar .title').filter({ visible: true });
	const before = isMobile ? (await title.boundingBox())!.y : 0;
	await shuffle(page, 1);
	if (isMobile) {
		await expect(page.locator('.navbar .opening').filter({ visible: true })).toContainText(/\w/);
		expect((await title.boundingBox())!.y).toBe(before);
	}

	// Looking back, the way back to the game stands clear of the board, not over its pieces.
	await moves(page).filter({ visible: true }).first().click();
	const back = page.getByRole('button', { name: 'Back to game' });
	await expect(back).toBeVisible();
	const board = (await page.locator('cg-board').boundingBox())!;
	const button = (await back.boundingBox())!;
	const above = button.y + button.height <= board.y;
	const below = button.y >= board.y + board.height;
	const beside = button.x >= board.x + board.width;
	expect(above || below || beside).toBe(true);
});

/** An iPhone's insets on its home screen: a status band over the page, the home indicator under it. */
const INSETS =
	':root:root { --safe-top: 0px !important; --safe-bottom: 34px !important; --status-bar: 11px !important; }';

for (const phone of [
	{ width: 402, height: 812, insets: true },
	{ width: 375, height: 667, insets: false }
])
	test(`at ${phone.width}×${phone.height}, every block of a game but the board keeps to one side gutter`, async ({
		page,
		isMobile
	}) => {
		test.skip(!isMobile, 'a phone’s layout');
		await page.setViewportSize({ width: phone.width, height: phone.height });
		if (phone.insets)
			await page.addInitScript((css) => {
				const add = () => {
					const style = document.createElement('style');
					style.textContent = css;
					document.head.append(style);
				};
				if (document.head) add();
				else document.addEventListener('DOMContentLoaded', add);
			}, INSETS);
		await startAgainst(page, 'Pip', '10 min');
		await shuffle(page, 1);
		// The board alone runs from edge to edge.
		const board = (await page.locator('[data-region="board"]').boundingBox())!;
		expect(board.x).toBe(0);
		expect(board.width).toBe(phone.width);

		// With the evaluation bar in a row of its own under the board too.
		await page.getByRole('button', { name: 'Options' }).click();
		await page.getByRole('dialog', { name: 'Options' }).getByText('Evaluation bar').click();
		await page.keyboard.press('Escape');
		await expect(page.locator('[data-gutter] [role="meter"]')).toBeVisible();
		await settled(page);
		await page.waitForTimeout(400);
		const evaluated = (await page.locator('[data-region="board"]').boundingBox())!;
		expect(evaluated.width, 'the board with the evaluation bar on').toBe(phone.width);

		const blocks = await page.locator('[data-gutter]').evaluateAll((regions) =>
			regions.map((region) => {
				const boxes = [...region.children]
					.map((child) => child.getBoundingClientRect())
					.filter((box) => box.width > 0);
				return {
					region: region.getAttribute('data-region') ?? region.className,
					left: Math.min(...boxes.map((box) => box.left)),
					right: Math.max(...boxes.map((box) => box.right))
				};
			})
		);
		expect(blocks.map((block) => block.region)).toEqual(
			expect.arrayContaining(['speech', 'opponent', 'own', 'strip', 'controls'])
		);
		const gutter = blocks[0]!.left;
		expect(gutter).toBeGreaterThanOrEqual(12);
		for (const block of blocks) {
			expect(block.left, `${block.region}, left`).toBeCloseTo(gutter, 0);
			expect(phone.width - block.right, `${block.region}, right`).toBeCloseTo(gutter, 0);
		}
	});

for (const phone of [
	{ width: 402, height: 700 },
	{ width: 375, height: 667 }
])
	test(`at ${phone.width}×${phone.height} in a browser, the voices keep room under the nav bar and shrink to fit`, async ({
		page,
		isMobile
	}) => {
		test.skip(!isMobile, 'a phone’s layout');
		await page.setViewportSize({ width: phone.width, height: phone.height });
		await startAgainst(page, 'Pip', '10 min');
		await shuffle(page, 1);
		await settled(page);
		await page.waitForTimeout(400);

		const board = (await page.locator('[data-region="board"]').boundingBox())!;
		expect(board.width).toBe(phone.width);

		const navbar = (await page.locator('.navbar').boundingBox())!;
		const top = navbar.y + navbar.height;
		const face = (await page.locator('[data-region="speech"] .speaker').boundingBox())!;
		const bubble = (await page.locator('[data-region="speech"] .bubble').last().boundingBox())!;
		expect(face.y - top, 'room over the face').toBeGreaterThanOrEqual(8);
		expect(bubble.y - top, 'room over the bubble').toBeGreaterThanOrEqual(8);

		const opponent = (await page.locator('[data-region="opponent"]').boundingBox())!;
		expect(face.y + face.height).toBeLessThanOrEqual(opponent.y + 0.5);
		expect(bubble.y + bubble.height).toBeLessThanOrEqual(opponent.y + 0.5);

		const clipped = await page
			.locator('[data-region="speech"] .words')
			.evaluateAll(
				(all) => all.filter((words) => words.scrollHeight > words.clientHeight + 1).length
			);
		expect(clipped, 'lines cut short').toBe(0);
	});

for (const phone of [
	{ width: 402, height: 812, insets: true },
	{ width: 402, height: 700, insets: false }
])
	test(`at ${phone.width}×${phone.height}, the speaker's face and bubble stand centred on each other and in the voices`, async ({
		page,
		isMobile
	}) => {
		test.skip(!isMobile, 'a phone’s layout');
		await page.setViewportSize({ width: phone.width, height: phone.height });
		if (phone.insets)
			await page.addInitScript((css) => {
				const add = () => {
					const style = document.createElement('style');
					style.textContent = css;
					document.head.append(style);
				};
				if (document.head) add();
				else document.addEventListener('DOMContentLoaded', add);
			}, INSETS);
		await startAgainst(page, 'Pip', '10 min');
		await expect(page.locator('[data-region="speech"] .bubble')).toHaveCount(1);
		await settled(page);
		await page.waitForTimeout(600);

		const middle = (box: { y: number; height: number }) => box.y + box.height / 2;
		const area = (await page.locator('[data-region="speech"] .speech-area').boundingBox())!;
		const face = (await page.locator('[data-region="speech"] .speaker').boundingBox())!;
		const bubble = (await page.locator('[data-region="speech"] .bubble').boundingBox())!;
		expect(Math.abs(middle(face) - middle(bubble)), 'face against bubble').toBeLessThanOrEqual(1.5);
		expect(Math.abs(middle(bubble) - middle(area)), 'bubble in the voices').toBeLessThanOrEqual(
			1.5
		);
	});
