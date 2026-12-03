import type { Fen, Uci } from '#lib/chess/types.ts';

export type PuzzleId = string & { readonly __brand: 'PuzzleId' };

/** A puzzle from the Lichess puzzle database. */
export interface Puzzle {
	readonly id: PuzzleId;
	/** The position before the opponent's move that sets the puzzle. */
	readonly fen: Fen;
	/** The opponent's move, then the solution: the player's moves and the replies between them. */
	readonly moves: readonly Uci[];
	readonly rating: number;
	/** The Glicko deviation of the puzzle's rating. */
	readonly deviation: number;
	/** Lichess's theme keys, such as `fork` or `mateIn2`. */
	readonly themes: readonly string[];
}
