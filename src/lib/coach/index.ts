import type { Color, Evaluation, Fen, SquareName, Uci } from '#lib/chess/types.ts';
import type { MoveJudgement } from '#lib/review/index.ts';

export type CoachTone = 'praise' | 'neutral' | 'warning' | 'alarm';

export type CoachBrush = 'best' | 'played' | 'threat' | 'idea';

export type CoachShape =
	| {
			readonly kind: 'arrow';
			readonly from: SquareName;
			readonly to: SquareName;
			readonly brush: CoachBrush;
	  }
	| { readonly kind: 'circle'; readonly square: SquareName; readonly brush: CoachBrush };

export interface CoachNote {
	readonly tone: CoachTone;
	/** One short line, such as "Blunder. Your knight on f3 is now undefended." */
	readonly headline: string;
	/** One to three sentences that teach the idea behind the move. */
	readonly body: string;
	readonly shapes: readonly CoachShape[];
}

export interface ExplainArgs {
	readonly fenBefore: Fen;
	readonly uci: Uci;
	readonly before: Evaluation;
	readonly after: Evaluation;
	readonly judgement: MoveJudgement;
	/** The colour the coach speaks to as "you". The move may be the opponent's. */
	readonly student: Color;
}

/** Explains why a move earned its judgement. Implementation: src/lib/coach. */
export declare function explainMove(args: ExplainArgs): CoachNote;

/**
 * A hint for the side to move. `level` 1 names the idea without the move, 2 points at the
 * piece to move, 3 gives the move.
 */
export declare function hintFor(args: {
	readonly fen: Fen;
	readonly evaluation: Evaluation;
	readonly level: 1 | 2 | 3;
}): CoachNote;
