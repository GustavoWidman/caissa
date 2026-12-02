import type { Color, GameResult, Score } from '#lib/chess/types.ts';
import type { Mood } from '#lib/faces/render.ts';
import type { MoveClass } from '#lib/review/index.ts';

/** How the game stands for the bot, from the engine's score. */
export type Standing = 'ahead' | 'level' | 'behind';

/** The bot's mood, and the standing it came from, which the next call needs. */
export interface MoodState {
	readonly mood: Mood;
	readonly standing: Standing;
}

export interface MoodInput {
	readonly botColor: Color;
	/** Null while the game is on. */
	readonly result: GameResult | null;
	/** The latest score the engine has for the game, from White's side, or null for none. */
	readonly score: Score | null;
	/** The badge of your move when it is the last move played, so the bot has yet to answer it. */
	readonly yourMove: MoveClass | null;
	/** The side in check on the board, or null. */
	readonly check: Color | null;
}

/**
 * Centipawns from the bot's side that turn it smug or worried. It goes back to level only
 * once the score falls back past `LEAVE_CP`, so a score that hovers near the line does not
 * flicker the face.
 */
export const ENTER_CP = 150;
export const LEAVE_CP = 80;

const SURPRISING: ReadonlySet<MoveClass> = new Set(['brilliant', 'great']);
const GIFTS: ReadonlySet<MoveClass> = new Set(['blunder', 'miss', 'mistake']);

/** The score in centipawns from `side`, with a mate beyond any centipawn score. */
function centipawns(score: Score, side: Color): number {
	if (score.kind === 'mate') return score.winner === side ? Infinity : -Infinity;
	return side === 'white' ? score.cp : -score.cp;
}

function standingOf(previous: Standing, score: Score | null, side: Color): Standing {
	if (!score) return previous;
	const cp = centipawns(score, side);
	if (cp >= ENTER_CP || (previous === 'ahead' && cp >= LEAVE_CP)) return 'ahead';
	if (cp <= -ENTER_CP || (previous === 'behind' && cp <= -LEAVE_CP)) return 'behind';
	return 'level';
}

/**
 * The bot's mood after a change in the game. The result decides at the end. During the game a
 * check on its king worries it, your brilliant or great move surprises it and your mistake
 * pleases it, each until it answers; otherwise it is smug when ahead and worried when behind.
 */
export function nextMood(previous: MoodState | null, input: MoodInput): MoodState {
	const standing = standingOf(previous?.standing ?? 'level', input.score, input.botColor);
	const { result } = input;
	if (result) {
		if (result.termination === 'aborted' || result.winner === null)
			return { mood: 'neutral', standing };
		return { mood: result.winner === input.botColor ? 'pleased' : 'beaten', standing };
	}
	if (input.check === input.botColor) return { mood: 'worried', standing };
	if (input.yourMove && SURPRISING.has(input.yourMove)) return { mood: 'surprised', standing };
	if (input.yourMove && GIFTS.has(input.yourMove)) return { mood: 'pleased', standing };
	const mood = standing === 'ahead' ? 'smug' : standing === 'behind' ? 'worried' : 'neutral';
	return { mood, standing };
}
