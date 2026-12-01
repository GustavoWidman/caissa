import type { Color, Fen, SquareName } from './types.ts';

/** The analysis aids drawn on the board. Each one is a pure function of the position. */
export type OverlayKind = 'undefended' | 'pinned' | 'checkable' | 'trapped';

export type Mark =
	/** A piece other than the king that no piece of its own colour defends. */
	| {
			readonly kind: 'undefended';
			readonly square: SquareName;
			readonly color: Color;
			readonly attacked: boolean;
	  }
	/** A piece that cannot move off the line from `by` to `to` without exposing the piece on `to`. */
	| {
			readonly kind: 'pinned';
			readonly square: SquareName;
			readonly color: Color;
			readonly by: SquareName;
			readonly to: SquareName;
			readonly absolute: boolean;
	  }
	/** A king the other side could give check to with one of `checks` if it were their move. */
	| {
			readonly kind: 'checkable';
			readonly square: SquareName;
			readonly color: Color;
			readonly checks: readonly { readonly from: SquareName; readonly to: SquareName }[];
	  }
	/** A piece that is attacked at a loss and has no safe square to go to. */
	| { readonly kind: 'trapped'; readonly square: SquareName; readonly color: Color };

/** The marks of the requested kinds for both colours. Implementation: src/lib/chess. */
export declare function findMarks(fen: Fen, kinds: ReadonlySet<OverlayKind>): Mark[];
