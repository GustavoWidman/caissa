import { describe, expect, it } from 'vitest';
import type { BotId } from '#lib/bots/roster.ts';
import { PRESETS } from '#lib/game/setup.ts';
import { botGame as aided, game } from '#lib/store/fixtures.ts';
import { playerRating } from '#lib/store/rating.ts';
import { ratingTrend, rematches, sparkline, unfinished } from './summary.ts';

const DAY = 86_400_000;
const botGame = (id: string, at: number, rating: number, winner: 'white' | 'black' | null) =>
	aided(id, at, rating, winner, { assists: PRESETS.challenge });
const vs = (id: string, botId: string, at: number, winner: 'white' | 'black' | null) =>
	game({
		id,
		createdAt: at,
		updatedAt: at,
		black: { kind: 'bot', botId: botId as BotId, name: botId, rating: 1000 },
		result: { winner, termination: winner ? 'checkmate' : 'stalemate' }
	});

describe('unfinished', () => {
	it('finds the newest game without a result', () => {
		const open = game({ id: 'open', result: null });
		expect(unfinished([vs('a', 'bram', 3, 'white'), open])).toBe(open);
		expect(unfinished([vs('a', 'bram', 3, 'white')])).toBeUndefined();
	});
});

describe('ratingTrend', () => {
	it('counts the change over the last week from the rating before it', () => {
		const now = 30 * DAY;
		const games = [
			botGame('old', 1 * DAY, 1500, 'white'),
			botGame('new1', 25 * DAY, 1500, 'white'),
			botGame('new2', 29 * DAY, 1500, 'black')
		];
		const rating = playerRating(games);
		const trend = ratingTrend(rating, now);
		expect(trend.change).toBe(Math.round(rating.rating) - Math.round(rating.history[0]!.rating));
		expect(trend.points).toHaveLength(4);
		expect(trend.points[0]).toBe(1500);
	});

	it('has no change without a game in the week, and no points without games', () => {
		const rating = playerRating([botGame('old', DAY, 1500, 'white')]);
		expect(ratingTrend(rating, 30 * DAY).change).toBeNull();
		expect(ratingTrend(playerRating([]), 0)).toMatchObject({ change: null, points: [] });
	});
});

describe('rematches', () => {
	it('lists each bot once, newest first, with the last result against it', () => {
		const games = [
			vs('4', 'otto', 4, 'white'),
			vs('3', 'noor', 3, 'black'),
			vs('2', 'otto', 2, 'black'),
			game({ id: 'open', result: null }),
			vs('1', 'ingrid', 1, null)
		];
		const list = rematches(games);
		expect(list.map((r) => [r.botId, r.outcome])).toEqual([
			['otto', 'won'],
			['noor', 'lost'],
			['ingrid', 'draw']
		]);
		expect(rematches(games, 1)).toHaveLength(1);
	});
});

describe('sparkline', () => {
	it('draws a line across the box and needs two points', () => {
		expect(sparkline([1500], 100, 20)).toBeNull();
		const spark = sparkline([1500, 1520, 1510], 100, 20)!;
		expect(spark.line.startsWith('M0 ')).toBe(true);
		expect(spark.end[0]).toBe(100);
		expect(spark.area.endsWith('L100 20L0 20Z')).toBe(true);
	});
});
