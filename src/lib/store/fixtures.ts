import type { BotId } from '#lib/bots/roster.ts';
import { START_FEN } from '#lib/chess/position.ts';
import type { Color, Uci } from '#lib/chess/types.ts';
import { DEFAULT_ASSISTS } from './defaults.ts';
import type { GameId, GameRecord } from './index.ts';

/** A finished game of the player, as White, against a bot. Tests override what they need. */
export function game(overrides: Partial<Omit<GameRecord, 'id'>> & { id: string }): GameRecord {
	return {
		createdAt: 1_000,
		updatedAt: 1_000,
		deleted: false,
		white: { kind: 'human', name: 'You' },
		black: { kind: 'bot', botId: 'bram' as BotId, name: 'Bram', rating: 1000 },
		startFen: START_FEN,
		moves: ['e2e4', 'e7e5'] as Uci[],
		clocks: [],
		timeControl: null,
		assists: DEFAULT_ASSISTS,
		takebacks: 0,
		hints: 0,
		result: { winner: 'white', termination: 'resignation' },
		...overrides,
		id: overrides.id as GameId
	};
}

export function botGame(
	id: string,
	at: number,
	botRating: number,
	winner: Color | null,
	extra: Partial<Omit<GameRecord, 'id'>> = {}
): GameRecord {
	return game({
		id,
		createdAt: at,
		updatedAt: at,
		black: { kind: 'bot', botId: 'bot' as BotId, name: 'Bot', rating: botRating },
		result: { winner, termination: winner ? 'checkmate' : 'stalemate' },
		...extra
	});
}
