import type { OpeningBook, Opening } from '#lib/chess/openings.ts';
import type { ByColor, Color, EngineLine, Evaluation, Fen, Score, Uci } from '#lib/chess/types.ts';
import type { CoachNote } from '#lib/coach/index.ts';

export type MoveClass =
	| 'brilliant'
	| 'great'
	| 'best'
	| 'excellent'
	| 'good'
	| 'book'
	| 'forced'
	| 'inaccuracy'
	| 'mistake'
	| 'miss'
	| 'blunder';

export interface MoveJudgement {
	readonly class: MoveClass;
	/** Expected points the mover gave up against the best move, from 0 to 1. */
	readonly loss: number;
	/** The engine's best line from the position before the move. Null when no move was legal. */
	readonly best: EngineLine | null;
}

export interface JudgeArgs {
	readonly fenBefore: Fen;
	readonly uci: Uci;
	/** Evaluation before the move, ideally with at least two lines. */
	readonly before: Evaluation;
	/** Evaluation of the position after the move, at the same depth. */
	readonly after: Evaluation;
	/** Whether the position after the move is in the opening book. */
	readonly book: boolean;
}

/** White's expected score in a position, from 0 to 1. Implementation: src/lib/review. */
export declare function expectedPoints(score: Score): number;

/** Classifies one move. Implementation: src/lib/review. */
export declare function judgeMove(args: JudgeArgs): MoveJudgement;

export interface ReviewedPly {
	/** Index into the game's move list. */
	readonly ply: number;
	readonly color: Color;
	readonly uci: Uci;
	readonly san: string;
	readonly fenAfter: Fen;
	readonly judgement: MoveJudgement;
	readonly scoreAfter: Score;
	readonly note: CoachNote;
}

export interface GameReview {
	readonly plies: readonly ReviewedPly[];
	/** 0 to 100 per side. */
	readonly accuracy: ByColor<number>;
	readonly counts: ByColor<Readonly<Record<MoveClass, number>>>;
	/** Rating each side played at in this game, estimated from accuracy. */
	readonly performance: ByColor<number>;
	readonly opening: Opening | undefined;
	/** Plies where the expected score swung the most, biggest first. */
	readonly keyMoments: readonly number[];
}

export interface ReviewArgs {
	readonly startFen: Fen;
	readonly moves: readonly Uci[];
	/** One evaluation per position: index 0 is the start, index i follows move i. */
	readonly evals: readonly Evaluation[];
	readonly book: OpeningBook;
}

/** Reviews a finished or ongoing game. Implementation: src/lib/review. */
export declare function reviewGame(args: ReviewArgs): GameReview;
