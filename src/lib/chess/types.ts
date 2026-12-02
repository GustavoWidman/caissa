import type { Color, Role, SquareName } from 'chessops';

export type { Color, Role, SquareName };

/** A FEN that chessops parsed into a legal standard-chess position. */
export type Fen = string & { readonly __brand: 'Fen' };

/** A move in standard UCI notation: castling is the king's two-square move (`e1g1`). */
export type Uci = string & { readonly __brand: 'Uci' };

export type ByColor<T> = { readonly white: T; readonly black: T };

/** An engine score from White's point of view. */
export type Score =
	| { readonly kind: 'cp'; readonly cp: number }
	/** `moves` is full moves until mate; 0 means the position on the board is checkmate. */
	| { readonly kind: 'mate'; readonly winner: Color; readonly moves: number };

export interface EngineLine {
	readonly score: Score;
	readonly pv: readonly Uci[];
	readonly depth: number;
}

export interface Evaluation {
	readonly fen: Fen;
	readonly depth: number;
	/** The score of the position: the best line's score, or the result when no move is legal. */
	readonly score: Score;
	/** Best line first. Empty when the side to move has no legal move. */
	readonly lines: readonly EngineLine[];
}

export type Termination =
	| 'checkmate'
	| 'resignation'
	| 'timeout'
	| 'stalemate'
	| 'insufficient'
	| 'threefold'
	| 'fifty-move'
	| 'agreement'
	| 'aborted'
	/** Claimed by a player whose opponent stayed away through their own turn. */
	| 'abandoned'
	/** Ended because the other side's app sent something impossible. */
	| 'error';

export interface GameResult {
	readonly winner: Color | null;
	readonly termination: Termination;
}
