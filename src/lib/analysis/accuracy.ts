import { replay, turnOf } from '#lib/chess/position.ts';
import type { ByColor, Evaluation, Fen, Uci } from '#lib/chess/types.ts';
import { gameAccuracy, moveAccuracy } from '#lib/review/accuracy.ts';
import { expectedPoints, judgeMove } from '#lib/review/index.ts';

/**
 * Each side's accuracy from a game's evaluations, as the review computes it, without the coach
 * notes and opening lookups a full review also makes. For lists of many games.
 */
export function accuracyOf(
	startFen: Fen,
	moves: readonly Uci[],
	evals: readonly Evaluation[]
): ByColor<number> {
	const fens = replay(startFen, moves);
	const plies = moves.map((uci, ply) => {
		const { loss } = judgeMove({
			fenBefore: fens[ply]!,
			uci,
			before: evals[ply]!,
			after: evals[ply + 1]!,
			book: false
		});
		return { color: turnOf(fens[ply]!), accuracy: moveAccuracy(100 * loss) };
	});
	const winPercents = evals.map((e) => 100 * expectedPoints(e.score));
	return {
		white: gameAccuracy('white', plies, winPercents),
		black: gameAccuracy('black', plies, winPercents)
	};
}
