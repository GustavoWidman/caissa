import { expect, test } from '@playwright/test';
import { BOTS, type Moment } from '#lib/bots/roster.ts';
import { REMATCH_LINES } from '#lib/bots/speech.ts';
import { startBotGame } from './app.ts';

/**
 * A bot speaks in a bubble of a fixed size in its bar over the board, between its face and its
 * clock, with room for two lines. Every line a bot says in a game fits it on the narrowest phone.
 */

const MOMENTS: readonly Moment[] = [
	'yourBlunder',
	'myBlunder',
	'yourBrilliant',
	'check',
	'winning',
	'losing'
];

const LINES = [
	...BOTS.flatMap((bot) => [
		{ who: `${bot.id} greet`, line: bot.lines.greet },
		...MOMENTS.flatMap((moment) =>
			bot.lines[moment].map((line) => ({ who: `${bot.id} ${moment}`, line }))
		)
	]),
	...Object.entries(REMATCH_LINES).map(([outcome, line]) => ({ who: `rematch ${outcome}`, line }))
];

test.use({ viewport: { width: 375, height: 667 }, serviceWorkers: 'block' });

test('every line a bot says in a game fits its bubble beside its clock', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'the narrowest bar is a phone’s');
	await startBotGame(page, 'Pip', { colour: 'White', time: '10 min', preset: 'Challenge' });
	const top = page.locator('[data-region="top"]');
	const words = top.locator('.speech .words');
	await expect(words).toHaveText('Hi! Which one is the horse again?');
	await expect(top.getByRole('timer')).toBeVisible();

	// Each line in turn, measured in one go while the bubble is up.
	const misfits = await words.evaluate((el, lines) => {
		const bubble = el.closest('.bubble')!;
		const row = el.closest('[data-region="top"]')!.getBoundingClientRect();
		const face = el.closest('.player')!.querySelector('.face')!.getBoundingClientRect();
		const clock = el.closest('.player')!.querySelector('[role="timer"]')!.getBoundingClientRect();
		const out: string[] = [];
		for (const { who, line } of lines) {
			el.textContent = line;
			const box = bubble.getBoundingClientRect();
			const problems = [
				el.scrollHeight > el.clientHeight + 0.5 && 'runs past two lines',
				el.scrollWidth > el.clientWidth + 0.5 && 'runs past its width',
				(box.top < row.top || box.bottom > row.bottom) && 'out of its row',
				box.left < face.right && 'over the face',
				box.right > clock.left && 'over the clock'
			].filter(Boolean);
			if (problems.length) out.push(`${who}: “${line}” ${problems.join(', ')}`);
		}
		return out;
	}, LINES);
	expect(misfits).toEqual([]);
});
