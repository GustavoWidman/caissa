import { describe, expect, it } from 'vitest';
import { botGame as aidedGame } from './fixtures.ts';
import { ASSIST_KEYS, type Assists } from './index.ts';
import { playerRating, START_DEVIATION, START_RATING } from './rating.ts';

const UNAIDED = Object.fromEntries(ASSIST_KEYS.map((key) => [key, false])) as Assists;

/** A finished game against a bot with every assist off. */
const botGame = (...[id, at, rating, winner, extra]: Parameters<typeof aidedGame>) =>
	aidedGame(id, at, rating, winner, { assists: UNAIDED, ...extra });

describe('playerRating', () => {
	it('starts at the starting rating with no games', () => {
		expect(playerRating([])).toEqual({
			rating: START_RATING,
			deviation: START_DEVIATION,
			games: 0,
			history: []
		});
	});

	it('rises more for a win against a stronger bot than a weaker one', () => {
		const strong = playerRating([botGame('a', 1, 2000, 'white')]).rating;
		const weak = playerRating([botGame('a', 1, 1000, 'white')]).rating;
		expect(weak).toBeGreaterThan(START_RATING);
		expect(strong).toBeGreaterThan(weak);
	});

	it('falls after a loss and narrows its deviation', () => {
		const after = playerRating([botGame('a', 1, 1500, 'black')]);
		expect(after.rating).toBeLessThan(START_RATING);
		expect(after.deviation).toBeLessThan(START_DEVIATION);
	});

	it('scores the player as Black too', () => {
		const game = botGame('a', 1, 1500, 'black', {
			white: { kind: 'bot', botId: 'b' as never, name: 'Bot', rating: 1500 },
			black: { kind: 'human', name: 'You' }
		});
		expect(playerRating([game]).rating).toBeGreaterThan(START_RATING);
	});

	it('leaves out assisted, unfinished, aborted and deleted games', () => {
		const counted = botGame('a', 1, 1200, 'white');
		const skipped = [
			botGame('t', 2, 2500, 'white', { takebacks: 1 }),
			botGame('h', 3, 2500, 'white', { hints: 2 }),
			botGame('u', 4, 2500, 'white', { result: null }),
			botGame('x', 5, 2500, 'white', { result: { winner: null, termination: 'aborted' } }),
			botGame('d', 6, 2500, 'white', { deleted: true })
		];
		expect(playerRating([counted, ...skipped])).toEqual(playerRating([counted]));
	});

	it('leaves out a game that had any assist on', () => {
		const counted = botGame('a', 1, 1200, 'white');
		const skipped = ASSIST_KEYS.map((key, i) =>
			botGame(key, 2 + i, 2500, 'white', { assists: { ...UNAIDED, [key]: true } })
		);
		expect(playerRating([counted, ...skipped])).toEqual(playerRating([counted]));
	});

	it('replays games in the order they were played', () => {
		const win = botGame('w', 1, 1500, 'white');
		const loss = botGame('l', 2, 1500, 'black');
		const result = playerRating([loss, win]);
		expect(result.games).toBe(2);
		expect(result.history.map((p) => p.gameId)).toEqual(['w', 'l']);
		expect(result.rating).toBe(result.history[1]?.rating);
	});

	it('follows the Glicko-2 update for a first win against an equal bot', () => {
		// By hand from Glickman's steps: E = 0.5 and v = 4, so φ' = 1.4197 and μ' = 1.0078,
		// with the volatility moving too little to show at this precision.
		const after = playerRating([botGame('a', 1, 1500, 'white')]);
		expect(Math.abs(after.rating - 1675.1)).toBeLessThan(0.5);
		expect(Math.abs(after.deviation - 246.6)).toBeLessThan(0.5);
	});
});
