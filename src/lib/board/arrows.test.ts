import { describe, expect, it } from 'vitest';
import { arrowPath } from './arrows.ts';

type Point = [number, number];

const points = (d: string): Point[] =>
	d
		.replace(/^M|Z$/g, '')
		.split('L')
		.map((p) => p.split(' ').map(Number) as Point);

const near = (p: Point, q: Point, tolerance = 0.12) =>
	Math.hypot(p[0] - q[0], p[1] - q[1]) <= tolerance;

/** Whether the arrow's tip lands near a square's centre. */
const tipsAt = (d: string, centre: Point) => points(d).some((p) => near(p, centre));

describe('arrowPath', () => {
	it('runs a straight arrow from off the origin piece to near the target centre', () => {
		// e2 and e4 for White are the centres (4.5, 6.5) and (4.5, 4.5).
		const outline = points(arrowPath('e2', 'e4', 'white'));
		expect(outline).toHaveLength(7);
		const tail = outline.filter(([, y]) => y === Math.max(...outline.map((p) => p[1])));
		expect(tail).toHaveLength(2);
		for (const [, y] of tail) expect(y).toBeCloseTo(6.1);
		expect(tipsAt(arrowPath('e2', 'e4', 'white'), [4.5, 4.5])).toBe(true);
	});

	it('draws a knight move as an L, the two-square leg first', () => {
		// g1 to f3 for White: up two ranks along the g-file, then one file left.
		const outline = points(arrowPath('g1', 'f3', 'white'));
		expect(outline).toHaveLength(9);
		expect(outline.some(([x]) => x > 6.5 && x < 6.7)).toBe(true);
		expect(outline.some(([, y]) => y > 5.3 && y < 5.5)).toBe(true);
		expect(tipsAt(arrowPath('g1', 'f3', 'white'), [5.5, 5.5])).toBe(true);
		// b1 to d2: two files across first, then one rank up.
		const across = points(arrowPath('b1', 'd2', 'white'));
		expect(across).toHaveLength(9);
		expect(across.some(([, y]) => y > 7.55 && y < 7.65)).toBe(true);
	});

	it('draws any other pair straight, however long', () => {
		expect(points(arrowPath('d2', 'h4', 'white'))).toHaveLength(7);
		expect(points(arrowPath('a1', 'h8', 'white'))).toHaveLength(7);
	});

	it('follows the orientation', () => {
		expect(tipsAt(arrowPath('e2', 'e4', 'black'), [3.5, 3.5])).toBe(true);
		expect(tipsAt(arrowPath('e2', 'e4', 'black'), [4.5, 4.5])).toBe(false);
	});
});
