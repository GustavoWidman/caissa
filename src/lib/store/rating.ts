import { START, deviationOf, rate, ratingOf } from './glicko.ts';
import { ASSIST_KEYS, type GameId, type GameRecord } from './index.ts';

export interface RatingPoint {
	readonly gameId: GameId;
	/** When the game started. */
	readonly at: number;
	readonly rating: number;
	readonly deviation: number;
}

export interface PlayerRating {
	readonly rating: number;
	readonly deviation: number;
	/** Rated games played. */
	readonly games: number;
	/** The rating after each rated game, oldest first. */
	readonly history: readonly RatingPoint[];
}

export { START_DEVIATION, START_RATING } from './glicko.ts';

function rated(game: GameRecord): { botRating: number; score: number } | undefined {
	const { white, black, result } = game;
	if (game.deleted || !result || result.termination === 'aborted') return undefined;
	if (ASSIST_KEYS.some((key) => game.assists[key])) return undefined;
	if (game.takebacks > 0 || game.hints > 0) return undefined;
	const me = white.kind === 'human' ? 'white' : 'black';
	const bot = me === 'white' ? black : white;
	if (game[me].kind !== 'human' || bot.kind !== 'bot') return undefined;
	const score = result.winner === null ? 0.5 : result.winner === me ? 1 : 0;
	return { botRating: bot.rating, score };
}

export function playerRating(games: readonly GameRecord[]): PlayerRating {
	let glicko = START;
	const history: RatingPoint[] = [];

	for (const game of [...games].sort((a, b) => a.createdAt - b.createdAt)) {
		const outcome = rated(game);
		if (!outcome) continue;
		// A bot's rating is fixed, so its deviation is zero.
		glicko = rate(glicko, outcome.botRating, 0, outcome.score);
		history.push({
			gameId: game.id,
			at: game.createdAt,
			rating: ratingOf(glicko),
			deviation: deviationOf(glicko)
		});
	}

	return {
		rating: ratingOf(glicko),
		deviation: deviationOf(glicko),
		games: history.length,
		history
	};
}
