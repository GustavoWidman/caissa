import { isCheck, outcomeOf, turnOf } from '#lib/chess/position.ts';
import type { Color, Evaluation, Fen } from '#lib/chess/types.ts';
import type { MoveJudgement } from '#lib/review/index.ts';
import { pointsFor } from '#lib/review/points.ts';
import type { Bot, Moment } from './roster.ts';

/** The fewest plies between two of a bot's lines, so it doesn't chatter. */
export const QUIET_PLIES = 6;

/** The bot's expected score at or above which it counts as winning big: about +4.5 pawns. */
export const BIG_LEAD = 0.84;

export interface SpeechState {
	readonly bot: Bot;
	readonly botColor: Color;
	/** Every position from the start, the latest last. */
	readonly fens: readonly Fen[];
	/** Judgements by move index, as far as the analysis has got. */
	readonly judgements: ReadonlyMap<number, MoveJudgement>;
	readonly evaluations: ReadonlyMap<Fen, Evaluation>;
}

export interface Speech {
	readonly moment: Moment;
	readonly line: string;
}

/**
 * What the latest move gives the bot to say, if anything. A blunder by either side comes
 * first, then a brilliant or great move by the player, then the bot's lead crossing into
 * winning or losing big, then a check the bot just gave. Says nothing once the game is over;
 * the result lines cover that.
 */
export function momentAfter(state: SpeechState): Moment | null {
	const { botColor, fens, judgements, evaluations } = state;
	const index = fens.length - 2;
	if (index < 0 || outcomeOf(fens)) return null;
	const byBot = turnOf(fens[index]!) === botColor;
	const cls = judgements.get(index)?.class;
	if (cls === 'blunder') return byBot ? 'myBlunder' : 'yourBlunder';
	if (!byBot && (cls === 'brilliant' || cls === 'great')) return 'yourBrilliant';

	const before = evaluations.get(fens[index]!)?.score;
	const after = evaluations.get(fens[index + 1]!)?.score;
	if (before && after) {
		const was = pointsFor(before, botColor);
		const now = pointsFor(after, botColor);
		if (now >= BIG_LEAD && was < BIG_LEAD) return 'winning';
		if (now <= 1 - BIG_LEAD && was > 1 - BIG_LEAD) return 'losing';
	}
	if (byBot && isCheck(fens[index + 1]!)) return 'check';
	return null;
}

/** The bot's line for the latest move, varied by the move number. */
export function speechAfter(state: SpeechState): Speech | null {
	const moment = momentAfter(state);
	if (!moment) return null;
	const lines = state.bot.lines[moment];
	const move = Math.floor((state.fens.length - 2) / 2);
	return { moment, line: lines[move % lines.length]! };
}

/**
 * The bot's line for the latest move, unless it spoke fewer than QUIET_PLIES plies ago.
 * `spokeAt` is the ply of the position on which it last spoke, null if it has not.
 */
export function speechFor(state: SpeechState, spokeAt: number | null): Speech | null {
	const ply = state.fens.length - 1;
	if (spokeAt !== null && ply - spokeAt < QUIET_PLIES) return null;
	return speechAfter(state);
}

/**
 * What any bot says as a rematch begins, in place of its greeting: they have met. Keyed by
 * how the game before ended for the bot.
 */
export const REMATCH_LINES = {
	won: 'Back for more?',
	lost: 'Again! I’m ready this time.',
	drew: 'Let’s settle it this time.'
} as const;
