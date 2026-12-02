import { describe, expect, it } from 'vitest';
import { BANDS, BOTS, type Moment } from './roster.ts';

const MOMENTS: readonly Moment[] = [
	'yourBlunder',
	'myBlunder',
	'yourBrilliant',
	'check',
	'winning',
	'losing'
];

describe('the roster', () => {
	it('keeps the original fourteen bots', () => {
		const ids = BOTS.map((b) => b.id);
		for (const id of [
			'pip',
			'juniper',
			'otto',
			'marisol',
			'bram',
			'noor',
			'felix',
			'ingrid',
			'dante',
			'wen',
			'sasha',
			'theo',
			'vega',
			'caissa'
		])
			expect(ids).toContain(id);
	});

	it('lists unique bots from weakest to strongest', () => {
		expect(new Set(BOTS.map((b) => b.id)).size).toBe(BOTS.length);
		expect(new Set(BOTS.map((b) => b.name)).size).toBe(BOTS.length);
		const ratings = BOTS.map((b) => b.rating);
		expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
	});

	it('has six bots with six different personalities in every band', () => {
		for (const band of BANDS) {
			const bots = BOTS.filter((b) => b.band === band.id && b.personality);
			expect(bots, band.id).toHaveLength(6);
			expect(new Set(bots.map((b) => b.personality)).size, band.id).toBe(6);
			for (const b of bots) {
				expect(b.rating, b.id).toBeGreaterThanOrEqual(band.low);
				expect(b.rating, b.id).toBeLessThanOrEqual(band.high);
			}
		}
	});

	it('has the full engine on top, with no personality', () => {
		const top = BOTS.at(-1)!;
		expect(top.id).toBe('caissa');
		expect(top.personality).toBeNull();
		expect(BOTS.filter((b) => !b.personality)).toHaveLength(1);
	});

	it('gives every bot one or two plain lines for every moment', () => {
		for (const bot of BOTS) {
			const { greet, win, lose, draw } = bot.lines;
			const all = [greet, win, lose, draw];
			for (const moment of MOMENTS) {
				const lines = bot.lines[moment];
				expect(lines.length, `${bot.id} ${moment}`).toBeGreaterThanOrEqual(1);
				expect(lines.length, `${bot.id} ${moment}`).toBeLessThanOrEqual(2);
				all.push(...lines);
			}
			for (const line of all) {
				expect(line.trim(), bot.id).not.toBe('');
				expect(line, bot.id).not.toMatch(/—|–| - /);
			}
		}
	});
});
