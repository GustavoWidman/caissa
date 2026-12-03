import { START, START_RATING, deviationOf, rate, ratingOf } from '#lib/store/glicko.ts';
import type { PuzzleRecord } from '#lib/store/index.ts';
import type { PuzzleId } from './index.ts';

export interface PuzzlePoint {
	readonly id: PuzzleId;
	/** When the result was settled. */
	readonly at: number;
	readonly win: boolean;
	/** The rating after it. */
	readonly rating: number;
}

export interface PuzzleRating {
	readonly rating: number;
	readonly deviation: number;
	/** The rating after each rated puzzle, oldest first. */
	readonly history: readonly PuzzlePoint[];
}

/**
 * The puzzle rating, never stored: a Glicko-2 replay over the results, from 1500, as lichess
 * rates puzzles. Each puzzle is a game against its own rating and deviation.
 */
export function puzzleRating(records: readonly PuzzleRecord[]): PuzzleRating {
	let glicko = START;
	const history: PuzzlePoint[] = [];
	const rated = records.filter((r) => r.result && !r.deleted);
	rated.sort((a, b) => a.result!.at - b.result!.at);
	for (const { puzzle, result } of rated) {
		const { win, at } = result!;
		glicko = rate(glicko, puzzle.rating, puzzle.deviation, win ? 1 : 0);
		history.push({ id: puzzle.id, at, win, rating: ratingOf(glicko) });
	}
	return { rating: ratingOf(glicko), deviation: deviationOf(glicko), history };
}

/** What a puzzle did to the rating, in whole points, or null while its result is open. */
export function ratingChange(rating: PuzzleRating, id: PuzzleId): number | null {
	const i = rating.history.findIndex((p) => p.id === id);
	if (i < 0) return null;
	const before = i === 0 ? START_RATING : rating.history[i - 1]!.rating;
	return Math.round(rating.history[i]!.rating) - Math.round(before);
}

/** Wins in a row, counted back from the latest result. */
export function streakOf(rating: PuzzleRating): number {
	const lost = rating.history.findLastIndex((p) => !p.win);
	return rating.history.length - 1 - lost;
}
