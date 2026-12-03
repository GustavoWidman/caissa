import type { Fen, Uci } from '#lib/chess/types.ts';
import type { PuzzleRecord } from '#lib/store/index.ts';
import type { Puzzle, PuzzleId } from './index.ts';

/**
 * Black's king walks into the corner, and either rook mates on the back rank: Ra8# is the
 * solution, Rb8# mates as well.
 */
export const BACK_RANK: Puzzle = {
	id: 'back1' as PuzzleId,
	fen: '6k1/6pp/8/8/8/8/5PPP/RR4K1 b - - 0 1' as Fen,
	moves: ['g8h8', 'a1a8'] as Uci[],
	rating: 900,
	deviation: 76,
	themes: ['mate', 'mateIn1', 'backRankMate', 'oneMove']
};

/** A puzzle at a rating, otherwise like BACK_RANK. */
export const puzzleAt = (id: string, rating: number, themes: readonly string[] = []): Puzzle => ({
	...BACK_RANK,
	id: id as PuzzleId,
	rating,
	themes
});

/** A record of a puzzle played to the end. Tests override what they need. */
export function played(
	puzzle: Puzzle,
	win: boolean | null,
	at: number,
	extra: Partial<PuzzleRecord> = {}
): PuzzleRecord {
	return {
		puzzle,
		createdAt: at,
		updatedAt: at,
		deleted: false,
		theme: null,
		progress: puzzle.moves.length,
		result: win === null ? null : { win, at },
		done: win !== null,
		...extra
	};
}
