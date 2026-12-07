import { expect, test } from '@playwright/test';
import { BOTS, type Moment } from '#lib/bots/roster.ts';
import { REMATCH_LINES } from '#lib/bots/speech.ts';
import { explainMove, hintFor, inPlay } from '#lib/coach/index.ts';
import { CASES } from '#lib/coach/fixtures/cases.ts';
import { fen, judging } from '#lib/review/fixtures.ts';
import { judgeMove } from '#lib/review/index.ts';
import { startBotGame } from './app.ts';

/**
 * A game's voices speak over the board in bubbles of one fixed size, with room for three lines,
 * that never grow, scroll or fade out what they say. Every line a bot says in a game, and every
 * note the coach gives in play, fits one on the narrowest bubble a phone shows: 375 px wide and
 * tall enough for two, where the speaker's face is largest.
 */

const MOMENTS: readonly Moment[] = [
	'yourBlunder',
	'myBlunder',
	'yourBrilliant',
	'check',
	'winning',
	'losing'
];

interface Line {
	readonly who: string;
	readonly headline?: string;
	readonly text: string;
	/** Whether the headline leads with a move's class badge. */
	readonly badge?: boolean;
}

const BOT_LINES: Line[] = [
	...BOTS.flatMap((bot) => [
		{ who: `${bot.id} greet`, text: bot.lines.greet },
		{ who: `${bot.id} declines a draw`, text: `${bot.name} declines the draw.` },
		...MOMENTS.flatMap((moment) =>
			bot.lines[moment].map((text) => ({ who: `${bot.id} ${moment}`, text }))
		)
	]),
	...Object.entries(REMATCH_LINES).map(([outcome, text]) => ({ who: `rematch ${outcome}`, text }))
];

const COACH_LINES: Line[] = CASES.flatMap((c) => {
	const args = judging(fen(c.fen), c.move, [...c.before], [...c.after]);
	const note = explainMove({ ...args, judgement: judgeMove(args), student: c.student });
	const hints = ([1, 2, 3] as const).map((level) =>
		hintFor({ fen: args.fenBefore, evaluation: args.before, level })
	);
	return [
		{ who: `note: ${c.name}`, badge: true, ...inPlay(note) },
		...hints.map((hint, i) => ({ who: `hint ${i + 1}: ${c.name}`, ...inPlay(hint) }))
	].map(({ body, ...line }) => ({ ...line, text: body }));
});

test.use({
	viewport: { width: 375, height: 812 },
	serviceWorkers: 'block'
});

test('every line said in a game fits one bubble, which keeps its size', async ({
	page,
	isMobile
}) => {
	test.skip(!isMobile, 'the narrowest bubble is a phone’s');
	await startBotGame(page, 'Pip', { colour: 'White', time: '10 min', preset: 'Challenge' });
	const speech = page.locator('[data-region="speech"]');
	await expect(speech.getByText('Hi! Which one is the horse again?')).toBeVisible();
	// The greeting's bubble, whose size every line keeps; the area has room for a second.
	const words = speech.locator('.said-words').last();
	const area = (await speech.boundingBox())!;
	expect(area.height).toBeGreaterThanOrEqual(2 * 68);

	const misfits = await words.evaluate(
		(el, lines) => {
			const bubble = el.closest('.bubble')!;
			const box = el.closest('.words')!;
			const face = el.closest('[data-region="speech"]')!.querySelector('.speaker')!;
			const size = bubble.getBoundingClientRect();
			const text = el.querySelector('.said-text')!;
			// A headline runs into the line, bold, after the class badge of the move it names.
			const head = document.createElement('strong');
			head.className = text.className.replace('said-text', 'said-head');
			const out: string[] = [];
			for (const { who, headline, text: words, badge } of lines) {
				if (headline) el.prepend(head, ' ');
				else head.remove();
				head.innerHTML = badge
					? '<span style="display:inline-block;width:16px;height:16px;margin-right:4px"></span>'
					: '';
				head.append(headline ?? '');
				text.textContent = words;
				const now = bubble.getBoundingClientRect();
				const problems = [
					box.scrollHeight > box.clientHeight + 0.5 && 'runs past three lines',
					box.scrollWidth > box.clientWidth + 0.5 && 'runs past its width',
					(Math.abs(now.height - size.height) > 0.5 || Math.abs(now.width - size.width) > 0.5) &&
						'changes the bubble’s size',
					now.left < face.getBoundingClientRect().right && 'over the face'
				].filter(Boolean);
				if (problems.length)
					out.push(`${who}: “${headline ?? ''} ${words}” ${problems.join(', ')}`);
			}
			return out;
		},
		[...BOT_LINES, ...COACH_LINES]
	);
	expect(misfits).toEqual([]);
});
