import { ASSIST_KEYS, type GameId, type GameRecord } from './index.ts';

/**
 * The player's rating, derived from their games every time instead of stored, so syncing two
 * devices only ever merges games. It is Glicko-2 replayed over the rated games in the order
 * they were played, one game per rating period. Each bot counts as an opponent whose rating
 * is exactly its listed rating, with no deviation.
 */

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

export const START_RATING = 1500;
export const START_DEVIATION = 350;
const START_VOLATILITY = 0.06;
const TAU = 0.5;
const SCALE = 173.7178;
const EPSILON = 1e-6;

/**
 * A game rates when it finished, against a bot, with every assist off from start to end and no
 * takeback or hint used.
 */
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
	let mu = 0;
	let phi = START_DEVIATION / SCALE;
	let sigma = START_VOLATILITY;
	const history: RatingPoint[] = [];

	for (const game of [...games].sort((a, b) => a.createdAt - b.createdAt)) {
		const outcome = rated(game);
		if (!outcome) continue;
		const muOpp = (outcome.botRating - START_RATING) / SCALE;
		// The opponent's deviation is zero, so its g(φ) is 1.
		const expected = 1 / (1 + Math.exp(-(mu - muOpp)));
		const v = 1 / (expected * (1 - expected));
		const delta = v * (outcome.score - expected);
		sigma = nextVolatility(delta, phi, v, sigma);
		const phiStar = Math.sqrt(phi * phi + sigma * sigma);
		phi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
		mu += phi * phi * (outcome.score - expected);
		history.push({
			gameId: game.id,
			at: game.createdAt,
			rating: START_RATING + SCALE * mu,
			deviation: SCALE * phi
		});
	}

	return {
		rating: START_RATING + SCALE * mu,
		deviation: SCALE * phi,
		games: history.length,
		history
	};
}

/** Step 5 of Glickman's Glicko-2 paper: the Illinois algorithm on f(x) = 0. */
function nextVolatility(delta: number, phi: number, v: number, sigma: number): number {
	const a = Math.log(sigma * sigma);
	const f = (x: number) => {
		const ex = Math.exp(x);
		const d = phi * phi + v + ex;
		return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (TAU * TAU);
	};
	let A = a;
	let B: number;
	if (delta * delta > phi * phi + v) {
		B = Math.log(delta * delta - phi * phi - v);
	} else {
		let k = 1;
		while (f(a - k * TAU) < 0) k++;
		B = a - k * TAU;
	}
	let fA = f(A);
	let fB = f(B);
	while (Math.abs(B - A) > EPSILON) {
		const C = A + ((A - B) * fA) / (fB - fA);
		const fC = f(C);
		if (fC * fB <= 0) {
			A = B;
			fA = fB;
		} else {
			fA /= 2;
		}
		B = C;
		fB = fC;
	}
	return Math.exp(A / 2);
}
