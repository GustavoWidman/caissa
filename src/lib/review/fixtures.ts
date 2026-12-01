import { parseFenText, play } from '#lib/chess/position.ts';
import type { EngineLine, Evaluation, Fen, Score, Uci } from '#lib/chess/types.ts';

export const fen = (text: string): Fen => parseFenText(text)!;

export const cp = (value: number): Score => ({ kind: 'cp', cp: value });
export const mate = (winner: 'white' | 'black', moves: number): Score => ({
	kind: 'mate',
	winner,
	moves
});

/** A line from a score and a space-separated UCI principal variation. */
export const line = (score: Score, pv: string): EngineLine => ({
	score,
	pv: pv.split(' ') as Uci[],
	depth: 18
});

export const evaluation = (position: Fen, ...lines: EngineLine[]): Evaluation => ({
	fen: position,
	depth: 18,
	score: lines[0]?.score ?? cp(0),
	lines
});

/**
 * The arguments for judging `uci` in `position`. `after` is the score once it is played, or
 * the engine lines from there.
 */
export function judging(
	position: Fen,
	uci: string,
	before: EngineLine[],
	after: Score | EngineLine[],
	book = false
) {
	const fenAfter = play(position, uci as Uci);
	return {
		fenBefore: position,
		uci: uci as Uci,
		before: evaluation(position, ...before),
		after: Array.isArray(after)
			? evaluation(fenAfter, ...after)
			: { fen: fenAfter, depth: 18, score: after, lines: [] },
		book
	};
}
