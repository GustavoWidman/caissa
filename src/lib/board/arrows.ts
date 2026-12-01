import type { Color, SquareName } from '#lib/chess/types.ts';

/** Arrow sizes in squares. */
const SHAFT_WIDTH = 0.2;
const HEAD_WIDTH = 0.5;
const HEAD_LENGTH = 0.38;
/** The tail starts off the origin's centre, clear of the piece standing there. */
const TAIL_OFFSET = 0.4;
/** The tip stops just short of the target's centre. */
const TIP_INSET = 0.08;

type Point = readonly [number, number];

/** A square's centre in the board's 8×8 viewBox as the viewer sees it, a8 top-left for White. */
function centre(square: SquareName, orientation: Color): Point {
	const file = square.charCodeAt(0) - 97;
	const rank = Number(square[1]) - 1;
	return orientation === 'white' ? [file + 0.5, 7.5 - rank] : [7.5 - file, rank + 0.5];
}

const add = (p: Point, q: Point, k = 1): Point => [p[0] + q[0] * k, p[1] + q[1] * k];

function unit(from: Point, to: Point): Point {
	const dx = to[0] - from[0];
	const dy = to[1] - from[1];
	const length = Math.hypot(dx, dy);
	return [dx / length, dy / length];
}

/** The left-hand normal of a direction. */
const normal = ([x, y]: Point): Point => [-y, x];

/**
 * The spine an arrow follows: straight, or for a knight-shaped pair an L that runs the
 * two-square leg first and turns into the one-square leg.
 */
function spine(a: Point, b: Point): Point[] {
	const dx = Math.abs(b[0] - a[0]);
	const dy = Math.abs(b[1] - a[1]);
	if (dx === 1 && dy === 2) return [a, [a[0], b[1]], b];
	if (dx === 2 && dy === 1) return [a, [b[0], a[1]], b];
	return [a, b];
}

/**
 * The outline of the arrow from one square to another as an SVG path in the board's 8×8
 * viewBox: a flat-tailed shaft with mitred corners and a sharp triangular head.
 */
export function arrowPath(from: SquareName, to: SquareName, orientation: Color): string {
	const points = spine(centre(from, orientation), centre(to, orientation));
	const dirs = points.slice(1).map((p, i) => unit(points[i]!, p));
	const first = dirs[0]!;
	const last = dirs[dirs.length - 1]!;
	const tail = add(points[0]!, first, TAIL_OFFSET);
	const tip = add(points[points.length - 1]!, last, -TIP_INSET);
	const base = add(tip, last, -HEAD_LENGTH);

	const half = SHAFT_WIDTH / 2;
	const side = (sign: 1 | -1): Point[] => {
		const corners = points.slice(1, -1).map((corner, i) => {
			const n1 = normal(dirs[i]!);
			const n2 = normal(dirs[i + 1]!);
			const miter = half / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
			return add(corner, [n1[0] + n2[0], n1[1] + n2[1]], sign * miter);
		});
		return [
			add(tail, normal(first), sign * half),
			...corners,
			add(base, normal(last), sign * half)
		];
	};
	const outline = [
		...side(1),
		add(base, normal(last), HEAD_WIDTH / 2),
		tip,
		add(base, normal(last), -HEAD_WIDTH / 2),
		...side(-1).reverse()
	];
	const round = (n: number) => Math.round(n * 1000) / 1000;
	return `M${outline.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z`;
}
