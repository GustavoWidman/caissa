import { resolve } from '$app/paths';
import { botById } from '#lib/bots/roster.ts';
import type { Color } from '#lib/chess/types.ts';
import type { GameRecord, Player } from '#lib/store/index.ts';

export type Outcome = 'won' | 'lost' | 'draw' | 'unfinished';

/** What a list of games shows for one game, from the person's side of the board. */
export interface GameSummary {
	/** The side the person played: the human one, or White in a game between two people. */
	readonly you: Color;
	readonly opponent: Player;
	/** The opponent's avatar hue and rating, for a bot. */
	readonly hue: number | undefined;
	readonly rating: number | undefined;
	readonly outcome: Outcome;
	/** Full moves played. */
	readonly moves: number;
	readonly date: string;
	/** Review for a finished game, the board for an unfinished one. */
	readonly href: string;
}

export function summarize(game: GameRecord, now = new Date()): GameSummary {
	const you: Color = game.black.kind === 'human' && game.white.kind !== 'human' ? 'black' : 'white';
	const opponent = you === 'white' ? game.black : game.white;
	const updated = new Date(game.updatedAt);
	return {
		you,
		opponent,
		hue: opponent.kind === 'bot' ? botById(opponent.botId)?.hue : undefined,
		rating: opponent.kind === 'bot' ? opponent.rating : undefined,
		outcome: !game.result
			? 'unfinished'
			: game.result.winner === null
				? 'draw'
				: game.result.winner === you
					? 'won'
					: 'lost',
		moves: Math.ceil(game.moves.length / 2),
		date: updated.toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			year: updated.getFullYear() === now.getFullYear() ? undefined : 'numeric'
		}),
		href: game.result
			? resolve('/review/[id]', { id: game.id })
			: resolve('/play/[id]', { id: game.id })
	};
}
