import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DURATIONS } from './motion.ts';

const css = readFileSync('src/app.css', 'utf8');

function token(name: string): number {
	const match = new RegExp(`${name}:\\s*(\\d+)ms;`).exec(css);
	if (!match) throw new Error(`${name} not found in app.css`);
	return Number(match[1]);
}

describe('motion', () => {
	it('gives scripts the durations the style sheets use', () => {
		expect(DURATIONS).toEqual({
			fast: token('--dur-fast'),
			base: token('--dur'),
			slow: token('--dur-slow'),
			data: token('--dur-data')
		});
	});
});
