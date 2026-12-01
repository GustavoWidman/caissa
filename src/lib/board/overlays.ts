import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import type { Mark } from '#lib/chess/overlays.ts';
import type { SquareName } from '#lib/chess/types.ts';
import type { CoachShape } from '#lib/coach/index.ts';
import { discSvg } from '#lib/ui/classes.ts';
import { MARK_COLORS } from './themes.ts';

const classOf = (mark: Mark): string =>
	mark.kind === 'undefended' && mark.attacked
		? 'mark-undefended mark-attacked'
		: `mark-${mark.kind}`;

/** Square classes for the board's `squareClasses`. Marks on one square share it. */
export function marksToSquareClasses(marks: readonly Mark[]): Map<SquareName, string> {
	const out = new Map<SquareName, string>();
	for (const mark of marks) {
		const prev = out.get(mark.square);
		out.set(mark.square, prev ? `${prev} ${classOf(mark)}` : classOf(mark));
	}
	return out;
}

const PIN_GLYPH =
	'<g transform="rotate(40)">' +
	'<path d="M-2.6-6.4H2.6L2-1.6 4.4 1.2H-4.4L-2-1.6Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>' +
	'<path d="M0 1.2V6.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></g>';

const LOCK_GLYPH =
	'<path d="M-3-1.4V-3.2C-3-5.2-1.7-6.4 0-6.4 1.7-6.4 3-5.2 3-3.2V-1.4" fill="none" stroke="currentColor" stroke-width="2"/>' +
	'<path d="M-5-1.6H5V5.8H-5Z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>';

type MarkerKind = 'pinned' | 'trapped';

const MARKERS: Readonly<Record<MarkerKind, string>> = {
	pinned: discSvg(MARK_COLORS.pin, PIN_GLYPH),
	trapped: discSvg(MARK_COLORS.trapped, LOCK_GLYPH)
};

/** Marker radius and the centre of the first one, in hundredths of a square. */
const MARKER_RADIUS = 13;
const MARKER_X = 16;
const MARKER_Y = 83;

/** A square's markers side by side from its bottom-left corner. */
function markerShape(square: SquareName, kinds: readonly MarkerKind[]): DrawShape {
	const scale = MARKER_RADIUS / 10;
	const html = kinds
		.map((kind, i) => {
			const x = MARKER_X + i * (2 * MARKER_RADIUS + 2);
			return `<g transform="translate(${x} ${MARKER_Y}) scale(${scale})">${MARKERS[kind]}</g>`;
		})
		.join('');
	return { orig: square as Key, customSvg: { html } };
}

/**
 * The shapes that go with the marks: the line from pinner to the piece behind, each available
 * check, and a small marker on each pinned or trapped piece.
 */
export function marksToShapes(marks: readonly Mark[]): DrawShape[] {
	const markers = new Map<SquareName, Set<MarkerKind>>();
	const lines = marks.flatMap((mark): DrawShape[] => {
		if (mark.kind === 'pinned' || mark.kind === 'trapped')
			markers.set(mark.square, new Set(markers.get(mark.square)).add(mark.kind));
		if (mark.kind === 'pinned')
			return [{ orig: mark.by as Key, dest: mark.to as Key, brush: 'pin' }];
		if (mark.kind === 'checkable')
			return mark.checks.map((c) => ({ orig: c.from as Key, dest: c.to as Key, brush: 'check' }));
		return [];
	});
	return [
		...lines,
		...[...markers].map(([square, kinds]) => markerShape(square, [...kinds].sort()))
	];
}

export function coachShapes(shapes: readonly CoachShape[]): DrawShape[] {
	return shapes.map((s) =>
		s.kind === 'arrow'
			? { orig: s.from as Key, dest: s.to as Key, brush: s.brush }
			: { orig: s.square as Key, brush: s.brush }
	);
}
