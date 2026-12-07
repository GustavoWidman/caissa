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

/**
 * The most characters a note says in play, headline and sentence together: what three lines of a
 * game's speech bubble hold on the narrowest phone.
 */
export const IN_PLAY_CHARS = 88;

/**
 * What the coach says of a note during a game, where it speaks in a bubble of a fixed size: the
 * headline, and the body's first sentence where both fit the bubble. The whole note waits for
 * the game's review.
 */
export function inPlay(note: Pick<CoachNote, 'headline' | 'body'>): {
	headline: string;
	body: string;
} {
	const [first = ''] = note.body.split(/(?<=[.!?]) (?=[A-Z0-9])/);
	const fits = note.headline.length + 1 + first.length <= IN_PLAY_CHARS;
	return { headline: note.headline, body: fits ? first : '' };
}

export { explainMove } from './explain.ts';
export { hintFor } from './hint.ts';
