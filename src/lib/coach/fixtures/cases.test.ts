import { describe, expect, it } from 'vitest';
import { fen, judging } from '#lib/review/fixtures.ts';
import { judgeMove } from '#lib/review/index.ts';
import { explainMove } from '../index.ts';
import { CASES } from './cases.ts';

/** No note may name a tactic without saying which one. */
const NEVER = [/\btactic\b/i];
const MAX_SENTENCES = 3;

describe('coach notes', () => {
	it.each(CASES.map((c) => [c.name, c] as const))('%s', (_, c) => {
		const args = judging(fen(c.fen), c.move, [...c.before], [...c.after]);
		const judgement = judgeMove(args);
		const note = explainMove({ ...args, judgement, student: c.student });
		const text = `${note.headline} ${note.body}`;
		expect(judgement.class).toBe(c.class);
		for (const phrase of c.says) expect(text).toContain(phrase);
		for (const phrase of c.never) expect(text).not.toContain(phrase);
		for (const pattern of NEVER) expect(text).not.toMatch(pattern);
		expect(note.body.split(/(?<=\.) (?=[A-Z0-9])/).filter(Boolean).length).toBeLessThanOrEqual(
			MAX_SENTENCES
		);
	});
});
