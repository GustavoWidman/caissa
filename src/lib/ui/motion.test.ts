import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DURATIONS } from './motion.ts';

const css = readFileSync('src/app.css', 'utf8');

function token(name: string): number {
	const match = new RegExp(`${name}:\\s*(\\d+)ms;`).exec(css);
	if (!match) throw new Error(`${name} not found in app.css`);
	return Number(match[1]);
}

/** The progress of a `cubic-bezier()` token at each fraction of its duration. */
function curve(name: string): (x: number) => number {
	const match = new RegExp(`${name}:\\s*cubic-bezier\\(([^)]*)\\);`).exec(css);
	if (!match) throw new Error(`${name} not found in app.css`);
	const [x1, y1, x2, y2] = match[1]!.split(',').map(Number) as [number, number, number, number];
	const at = (t: number, a: number, b: number) =>
		3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
	return (x) => {
		let [lo, hi] = [0, 1];
		for (let i = 0; i < 40; i++) {
			const mid = (lo + hi) / 2;
			if (at(mid, x1, x2) < x) lo = mid;
			else hi = mid;
		}
		return at(lo, y1, y2);
	};
}

describe('motion', () => {
	it('gives scripts the durations the style sheets use', () => {
		expect(DURATIONS).toEqual({
			fast: token('--dur-fast'),
			base: token('--dur'),
			slow: token('--dur-slow'),
			data: token('--dur-data'),
			exit: token('--dur-exit')
		});
	});

	it('slides a screen across in even steps at 60 frames a second', () => {
		const progress = curve('--ease-slide');
		const frames = Math.ceil(token('--dur-slow') / (1000 / 60));
		const at = Array.from({ length: frames + 1 }, (_, i) => progress(Math.min(1, i / frames)));
		const steps = at.slice(1).map((p, i) => p - at[i]!);
		// A first frame drawn late shows the screen a few points in, not a quarter of the way.
		expect(steps[0]).toBeLessThan(0.05);
		expect(Math.max(...steps)).toBeLessThan(0.15);
	});
});
