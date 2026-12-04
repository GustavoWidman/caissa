import type { Fen, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { Maia } from '#lib/maia/index.ts';
import type { Bot } from './roster.ts';

export {
	BANDS,
	BOTS,
	PERSONALITY_NAMES,
	bandOf,
	botById,
	type BandId,
	type Bot,
	type BotId,
	type BotLines,
	type Moment,
	type Personality
} from './roster.ts';
export {
	REMATCH_LINES,
	momentAfter,
	speechAfter,
	speechFor,
	type Speech,
	type SpeechState
} from './speech.ts';

export interface BotMove {
	readonly uci: Uci;
	/**
	 * How long the bot should appear to think, in milliseconds from the request, engine time
	 * included: show the move once this much time has passed.
	 */
	readonly delayMs: number;
}

export interface ChooseMoveArgs {
	readonly bot: Bot;
	readonly fen: Fen;
	/** Moves played so far from the game's start position. */
	readonly history: readonly Uci[];
	readonly engine: Engine;
	/** Uniform in [0, 1). Seeded in tests so a bot's choice is reproducible. */
	readonly random: () => number;
	/** The bot's remaining clock time, or null in untimed games. */
	readonly clockMs: number | null;
	/**
	 * Maia, for a bot that plays with it. Without it such a bot falls back to choosing among the
	 * engine's lines.
	 */
	readonly maia?: Maia;
	/** Every position from the game's start, `fen` last. Maia reads the last eight. */
	readonly positions?: readonly Fen[];
	/** Told when Maia fails to predict and the bot falls back on the engine's lines. */
	readonly onMaiaError?: (error: unknown) => void;
	readonly signal?: AbortSignal;
}

export { chooseMove } from './choose.ts';
