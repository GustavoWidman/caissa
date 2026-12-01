import type { Color, Score } from '#lib/chess/types.ts';

/** The lichess fit of game results to centipawns. */
export const CP_SCALE = 0.00368208;

/** White's expected score in a position, from 0 to 1. */
export function expectedPoints(score: Score): number {
	if (score.kind === 'mate') return score.winner === 'white' ? 1 : 0;
	return 1 / (1 + Math.exp(-CP_SCALE * score.cp));
}

/** The expected score of `color`, from 0 to 1. */
export function pointsFor(score: Score, color: Color): number {
	const white = expectedPoints(score);
	return color === 'white' ? white : 1 - white;
}
