import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import type { Mark } from '#lib/chess/overlays.ts';
import type { SquareName } from '#lib/chess/types.ts';
import type { CoachShape } from '#lib/coach/index.ts';
import { discSvg } from '#lib/ui/classes.ts';
import { MARK_COLORS } from './themes.ts';

/** The badges a marked piece can carry, in the order they sit from the corner. */
const BADGES = ['hanging', 'undefended', 'checkable', 'pinned', 'trapped'] as const;

type Badge = (typeof BADGES)[number];

const stroke = (d: string) =>
	`<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`;

/** White glyphs drawn in a disc of radius 10. */
const GLYPHS: Readonly<Record<Badge, string>> = {
	undefended: '<circle r="4.4" fill="none" stroke="currentColor" stroke-width="2.4"/>',
	hanging: stroke('M0-5.2V1.2') + '<circle cy="5" r="1.5" fill="currentColor"/>',
	checkable: stroke('M0-5V5M-5 0H5'),
	pinned:
		'<g transform="rotate(40)">' +
		'<path d="M-2.6-6.4H2.6L2-1.6 4.4 1.2H-4.4L-2-1.6Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>' +
		'<path d="M0 1.2V6.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></g>',
	trapped:
		'<path d="M-3-1.4V-3.2C-3-5.2-1.7-6.4 0-6.4 1.7-6.4 3-5.2 3-3.2V-1.4" fill="none" stroke="currentColor" stroke-width="2"/>' +
		'<path d="M-5-1.6H5V5.8H-5Z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>'
};

const badgeOf = (mark: Mark): Badge =>
	mark.kind === 'undefended' && mark.attacked ? 'hanging' : mark.kind;

/** Badge radius and the centre of the first one, in hundredths of a square. */
const BADGE_RADIUS = 14;
const BADGE_X = 17;
const BADGE_Y = 83;

/** A square's badges side by side from its bottom-left corner. */
function badgeShape(square: SquareName, badges: readonly Badge[]): DrawShape {
	const scale = BADGE_RADIUS / 10;
	const html = badges
		.map((badge, i) => {
			const x = BADGE_X + i * (2 * BADGE_RADIUS + 1);
			return (
				`<g class="aid aid-${badge}" transform="translate(${x} ${BADGE_Y}) scale(${scale})">` +
				`${discSvg(MARK_COLORS[badge], GLYPHS[badge])}</g>`
			);
		})
		.join('');
	return { orig: square as Key, customSvg: { html } };
}

/** One shape per marked piece, carrying a small badge for each of its marks. */
export function marksToShapes(marks: readonly Mark[]): DrawShape[] {
	const bySquare = new Map<SquareName, Set<Badge>>();
	for (const mark of marks)
		bySquare.set(mark.square, new Set(bySquare.get(mark.square)).add(badgeOf(mark)));
	return [...bySquare].map(([square, badges]) =>
		badgeShape(
			square,
			BADGES.filter((badge) => badges.has(badge))
		)
	);
}

export function coachShapes(shapes: readonly CoachShape[]): DrawShape[] {
	return shapes.map((s) =>
		s.kind === 'arrow'
			? { orig: s.from as Key, dest: s.to as Key, brush: s.brush }
			: { orig: s.square as Key, brush: s.brush }
	);
}
