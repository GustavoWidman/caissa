import type { Fen, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { Bot } from './roster.ts';

export { BOTS, botById, type Bot, type BotId } from './roster.ts';

export interface BotMove {
	readonly uci: Uci;
	/** How long the bot should appear to think before the move shows, in milliseconds. */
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
	readonly signal?: AbortSignal;
}

/** Picks the bot's move in a position it must move in. Implementation: src/lib/bots. */
export declare function chooseMove(args: ChooseMoveArgs): Promise<BotMove>;
