import type { Color, Fen, Score } from '#lib/chess/types.ts';
import { formatScore } from '#lib/ui/format.ts';

/** A score with its sign from White's view: `+1.3`, `−0.4`, `#3`, `#−2`, or `1-0` on mate. */
export function signedScore(score: Score): string {
	if (score.kind === 'mate') {
		if (score.moves === 0) return formatScore(score);
		return score.winner === 'white' ? `#${score.moves}` : `#−${score.moves}`;
	}
	if (score.cp === 0) return '0.0';
	return `${score.cp > 0 ? '+' : '−'}${formatScore(score)}`;
}

/** The move number and dots before a move from `fen`: `12.` for White, `12…` for Black. */
export function moveLabel(fen: Fen): string {
	const [, turn, , , , full] = fen.split(' ');
	return `${full}${turn === 'w' ? '.' : '…'}`;
}

export const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');
