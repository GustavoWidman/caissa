import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import type { Color, SquareName } from '#lib/chess/types.ts';
import type { MoveClass } from '#lib/review/index.ts';

export interface MoveClassStyle {
	readonly label: string;
	readonly color: string;
	/**
	 * SVG markup for the badge's symbol, drawn in `currentColor` on a disc of radius 10 centred
	 * on the origin. Every symbol is a path, so it renders the same without any font.
	 */
	readonly glyph: string;
}

const fill = (d: string) =>
	`<path d="${d}" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>`;

const stroke = (d: string, width = 2.8) =>
	`<path d="${d}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

const dot = (x: number, y: number, r: number) =>
	`<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor"/>`;

const place = (x: number, scale: number, markup: string) =>
	`<g transform="translate(${x} 0) scale(${scale})">${markup}</g>`;

const BANG = fill('M-1.35-5.9H1.35L0.8 1.5H-0.8Z') + dot(0, 4.7, 1.65);

const QUERY =
	stroke(
		'M-3.1-2.9C-3.1-5.3-1.5-6.5 0.2-6.5 2.1-6.5 3.4-5.2 3.4-3.5 3.4-1.1 0.3-0.8 0.3 1.6',
		2.7
	) + dot(0.3, 4.7, 1.65);

function starPath(outer: number, inner: number, dy: number): string {
	const points = Array.from({ length: 10 }, (_, i) => {
		const r = i % 2 ? inner : outer;
		const a = (Math.PI / 5) * i - Math.PI / 2;
		return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a) + dy).toFixed(2)}`;
	});
	return `M${points.join('L')}Z`;
}

const STAR = fill(starPath(6.6, 2.8, 0.5));

const THUMB =
	fill('M-6.1-0.6H-3.7V5.3H-6.1Z') +
	fill(
		'M-2.6-0.5L-0.2-4.6C0.3-5.5 1-6.1 1.8-5.8 2.7-5.5 2.8-4.6 2.5-3.7L1.9-1.6H5C5.9-1.6 6.5-0.7 6.2 0.2L5 4.4C4.8 5 4.3 5.4 3.6 5.4H-2.6Z'
	);

const BOOK =
	fill('M-0.6-3.5C-2.2-4.8-4.5-5-6.3-4.1V4.4C-4.5 3.6-2.2 3.8-0.6 5Z') +
	fill('M0.6-3.5C2.2-4.8 4.5-5 6.3-4.1V4.4C4.5 3.6 2.2 3.8 0.6 5Z');

const ARROW = fill('M-5.4-1.5H0.4V-4.6L5.6 0 0.4 4.6V1.5H-5.4Z');

export const MOVE_CLASSES: Readonly<Record<MoveClass, MoveClassStyle>> = {
	brilliant: {
		label: 'Brilliant',
		color: '#1fa9a4',
		glyph: place(-2.75, 0.9, BANG) + place(2.75, 0.9, BANG)
	},
	great: { label: 'Great move', color: '#5a8ab0', glyph: BANG },
	best: { label: 'Best move', color: '#7eb34a', glyph: STAR },
	excellent: { label: 'Excellent', color: '#95bb4a', glyph: THUMB },
	good: { label: 'Good', color: '#93ad88', glyph: stroke('M-4.6 0.3L-1.4 3.5 4.7-2.9') },
	book: { label: 'Book', color: '#a78663', glyph: BOOK },
	forced: { label: 'Forced', color: '#8e8b86', glyph: ARROW },
	inaccuracy: {
		label: 'Inaccuracy',
		color: '#eebf57',
		glyph: place(-2.5, 0.86, QUERY) + place(3.4, 0.86, BANG)
	},
	mistake: { label: 'Mistake', color: '#e5902c', glyph: QUERY },
	miss: { label: 'Miss', color: '#ec6a54', glyph: stroke('M-3.7-3.7L3.7 3.7M3.7-3.7L-3.7 3.7') },
	blunder: {
		label: 'Blunder',
		color: '#c93430',
		glyph: place(-3.15, 0.8, QUERY) + place(3.15, 0.8, QUERY)
	}
};

/**
 * A disc of radius 10 centred on the origin with a white symbol, resting on a soft shadow
 * that reaches about 1.3 below the disc. `glyph` is drawn in `currentColor`.
 */
export function discSvg(color: string, glyph: string): string {
	return (
		'<circle cy="1.3" r="10" fill="#000" opacity="0.12"/>' +
		'<circle cy="0.7" r="10" fill="#000" opacity="0.16"/>' +
		`<circle r="10" fill="${color}"/>` +
		`<g color="#000" opacity="0.2" transform="translate(0 0.6)">${glyph}</g>` +
		`<g color="#fff">${glyph}</g>`
	);
}

/** The badge for a move class, as `discSvg` draws it. */
export function badgeSvg(moveClass: MoveClass): string {
	const { color, glyph } = MOVE_CLASSES[moveClass];
	return discSvg(color, glyph);
}

/** Whether a move was the one sought, as a puzzle marks it: a check, or a cross. */
export type MoveMark = 'correct' | 'incorrect';

export const MOVE_MARKS: Readonly<Record<MoveMark, MoveClassStyle>> = {
	correct: { label: 'Correct', color: '#6fae3c', glyph: MOVE_CLASSES.good.glyph },
	incorrect: { label: 'Incorrect', color: '#e9473c', glyph: MOVE_CLASSES.miss.glyph }
};

/** The badge for a move mark, as `discSvg` draws it. */
export function markSvg(mark: MoveMark): string {
	const { color, glyph } = MOVE_MARKS[mark];
	return discSvg(color, glyph);
}

/** A move badge's radius, in hundredths of a square. */
const BADGE_RADIUS = 21;
const OVERHANG = 10;

/**
 * Where a move badge on `square` is centred, in hundredths of a square from that square's
 * top-left corner as the viewer sees it: on the top-right corner, overhanging it except where
 * that would leave the board.
 */
function badgeCentre(square: SquareName, orientation: Color): readonly [number, number] {
	const white = orientation === 'white';
	const rightEdge = square[0] === (white ? 'h' : 'a');
	const topEdge = square[1] === (white ? '8' : '1');
	const inset = BADGE_RADIUS + 1;
	const x = rightEdge ? 100 - inset : 100 - BADGE_RADIUS + OVERHANG;
	const y = topEdge ? inset : BADGE_RADIUS - OVERHANG;
	return [x, y];
}

/**
 * The move badge on `square` as the viewer sees the board: its centre and radius, in squares
 * from the board's top-left corner.
 */
export function badgeOnBoard(
	square: SquareName,
	orientation: Color = 'white'
): { readonly x: number; readonly y: number; readonly radius: number } {
	const white = orientation === 'white';
	const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
	const rank = Number(square[1]) - 1;
	const [x, y] = badgeCentre(square, orientation);
	return {
		x: (white ? file : 7 - file) + x / 100,
		y: (white ? 7 - rank : rank) + y / 100,
		radius: BADGE_RADIUS / 100
	};
}

/**
 * A chessground shape that pins the move class badge to the top-right corner of a square as
 * the viewer sees it, overhanging the corner except where that would leave the board.
 */
export function annotationShape(
	square: SquareName,
	moveClass: MoveClass,
	orientation: Color = 'white'
): DrawShape {
	return badgeShape(square, badgeSvg(moveClass), orientation);
}

/** A chessground shape that pins a move mark's badge where `annotationShape` pins a class's. */
export function markShape(
	square: SquareName,
	mark: MoveMark,
	orientation: Color = 'white'
): DrawShape {
	return badgeShape(square, markSvg(mark), orientation);
}

function badgeShape(square: SquareName, svg: string, orientation: Color): DrawShape {
	const [x, y] = badgeCentre(square, orientation);
	const scale = BADGE_RADIUS / 10;
	return {
		orig: square as Key,
		customSvg: {
			html:
				`<g transform="translate(${x} ${y}) scale(${scale})">` +
				`<g class="move-badge">${svg}</g></g>`
		}
	};
}
