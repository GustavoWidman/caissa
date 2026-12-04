import { resolve } from '$app/paths';
import { botFace } from '#lib/bots/faces.ts';
import type { Color } from '#lib/chess/types.ts';
import { ownFaceSpec } from '#lib/faces/own.ts';
import type { FaceSpec } from '#lib/faces/render.ts';
import type { GameRecord, Player } from '#lib/store/index.ts';

export type Outcome = 'won' | 'lost' | 'draw' | 'unfinished';

/** What a list of games says while there is none yet, on Home and on Games alike. */
export const NO_GAMES = 'The games you finish show up here, ready for a review with me.';

/** What a list of games shows for one game, from the person's side of the board. */
export interface GameSummary {
	/** The side the person played: the human one, or White in a game between two people. */
	readonly you: Color;
	readonly opponent: Player;
	/** The opponent's face, for a bot or a friend on another device. */
	readonly face: FaceSpec | null;
	/** The opponent's rating, for a bot. */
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
		face:
			opponent.kind === 'bot'
				? botFace(opponent.botId, opponent.rating)
				: opponent.kind === 'friend' && opponent.face
					? ownFaceSpec(opponent.face)
					: null,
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
