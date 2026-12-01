import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import type { SquareName } from '#lib/chess/types.ts';
import type { MoveClass } from '#lib/review/index.ts';

export interface MoveClassStyle {
	readonly label: string;
	readonly color: string;
	/** SVG markup drawn on a disc of radius 10 centred on the origin. */
	readonly glyph: string;
}

const text = (s: string, size = 11) =>
	`<text y="0.5" font-size="${size}" font-weight="700" font-family="system-ui,-apple-system,sans-serif" text-anchor="middle" dominant-baseline="central" fill="#fff" letter-spacing="-0.6">${s}</text>`;

const stroke = (d: string, width = 2.4) =>
	`<path d="${d}" fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

const STAR =
	'<path d="M0-6.4L1.9-2.3 6.3-1.9 3-1 4 3.4 0 5.6-4 3.4-3-1-6.3-1.9-1.9-2.3Z" fill="#fff"/>';

const BOOK =
	'<path d="M-6-4.2C-4-5.2-1.6-5-0 -3.6 1.6-5 4-5.2 6-4.2V4.6C4 3.6 1.6 3.8 0 5.2-1.6 3.8-4 3.6-6 4.6Z" fill="#fff"/><path d="M0-3.6V5.2" stroke="currentColor" stroke-width="1.1"/>';

export const MOVE_CLASSES: Readonly<Record<MoveClass, MoveClassStyle>> = {
	brilliant: { label: 'Brilliant', color: '#2b9e90', glyph: text('!!', 10.5) },
	great: { label: 'Great move', color: '#4f84c2', glyph: text('!') },
	best: { label: 'Best move', color: '#6c9a3c', glyph: STAR },
	excellent: { label: 'Excellent', color: '#87a84e', glyph: stroke('M-4.6 2.4L0-2.2 4.6 2.4') },
	good: { label: 'Good', color: '#8a9878', glyph: stroke('M-4.8 0.4L-1.4 3.8 5 -2.8') },
	book: { label: 'Book', color: '#a2805f', glyph: BOOK },
	forced: { label: 'Forced', color: '#86827b', glyph: stroke('M-5 0H4.4M1 -3.6L4.6 0 1 3.6') },
	inaccuracy: { label: 'Inaccuracy', color: '#cfa236', glyph: text('?!', 10) },
	mistake: { label: 'Mistake', color: '#d6803a', glyph: text('?') },
	miss: { label: 'Miss', color: '#cf634f', glyph: stroke('M-3.8-3.8L3.8 3.8M3.8-3.8L-3.8 3.8') },
	blunder: { label: 'Blunder', color: '#c2443b', glyph: text('??', 10) }
};

/**
 * The badge for a move class on a disc of radius 10 centred on the origin, ringed in the page
 * colour so it reads on any square.
 */
export function badgeSvg(moveClass: MoveClass): string {
	const { color, glyph } = MOVE_CLASSES[moveClass];
	return (
		`<g color="${color}">` +
		`<circle r="10" fill="${color}" stroke-width="1.9" style="stroke:var(--bg)"/>` +
		`${glyph}</g>`
	);
}

/** A chessground shape that pins the move class badge to the top-right corner of a square. */
export function annotationShape(square: SquareName, moveClass: MoveClass): DrawShape {
	return {
		orig: square as Key,
		customSvg: { html: `<g transform="translate(84 16) scale(2)">${badgeSvg(moveClass)}</g>` }
	};
}
