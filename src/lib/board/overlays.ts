import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import type { Mark } from '#lib/chess/overlays.ts';
import type { SquareName } from '#lib/chess/types.ts';
import type { CoachShape } from '#lib/coach/index.ts';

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

/** The lines that go with the marks: pinner to the piece behind, and each available check. */
export function marksToShapes(marks: readonly Mark[]): DrawShape[] {
	return marks.flatMap((mark): DrawShape[] => {
		if (mark.kind === 'pinned')
			return [{ orig: mark.by as Key, dest: mark.to as Key, brush: 'pin' }];
		if (mark.kind === 'checkable')
			return mark.checks.map((c) => ({ orig: c.from as Key, dest: c.to as Key, brush: 'check' }));
		return [];
	});
}

export function coachShapes(shapes: readonly CoachShape[]): DrawShape[] {
	return shapes.map((s) =>
		s.kind === 'arrow'
			? { orig: s.from as Key, dest: s.to as Key, brush: s.brush }
			: { orig: s.square as Key, brush: s.brush }
	);
}
