import type { EngineLine, Evaluation, Score } from '#lib/chess/types.ts';

/** How close two lines' scores are, in centipawns, for their order to be the engine's whim. */
export const STEADY_CP = 25;

const cpOf = (score: Score) => (score.kind === 'cp' ? score.cp : null);

/**
 * The engine's lines in the order last shown, where it swaps two lines whose scores lie within
 * `STEADY_CP` of each other: as the depth climbs on a quiet position the engine flips between
 * near-equal moves, and the lines and the best-move arrow should not flip with it. A real
 * change, a wider gap or a mate, takes the engine's order. `shown` is what was on screen
 * before, for the same position, or null.
 */
export function steadyLines(shown: Evaluation | null, next: Evaluation): Evaluation {
	if (!shown || shown.fen !== next.fen) return next;
	const rank = new Map(shown.lines.map((line, i) => [line.pv[0], i]));
	const lines: EngineLine[] = [...next.lines];
	// A few lines at most: swap neighbours back into the shown order while they stay close.
	for (let pass = 0; pass < lines.length; pass++)
		for (let i = 0; i + 1 < lines.length; i++) {
			const [a, b] = [lines[i]!, lines[i + 1]!];
			const [ra, rb] = [rank.get(a.pv[0]), rank.get(b.pv[0])];
			if (ra === undefined || rb === undefined || ra < rb) continue;
			const [ca, cb] = [cpOf(a.score), cpOf(b.score)];
			if (ca === null || cb === null || Math.abs(ca - cb) > STEADY_CP) continue;
			[lines[i], lines[i + 1]] = [b, a];
		}
	return { ...next, lines };
}
