import { botFace } from '#lib/bots/faces.ts';
import type { FaceSpec } from '#lib/faces/render.ts';
import type { GameRecord } from '#lib/store/index.ts';
import { START_RATING, type PlayerRating } from '#lib/store/rating.ts';
import { summarize, type Outcome } from '#lib/ui/games.ts';

const DAY_MS = 86_400_000;

/** The newest unfinished game. `games` comes newest first, as the store lists them. */
export function unfinished(games: readonly GameRecord[]): GameRecord | undefined {
	return games.find((g) => !g.result);
}

export interface Trend {
	readonly rating: number;
	/** Rated games played. */
	readonly games: number;
	/** The change over the last `days`, or null without a rated game in them. */
	readonly change: number | null;
	/** The rating after each of the last rated games, oldest first, from where they started. */
	readonly points: readonly number[];
}

export function ratingTrend(
	rating: PlayerRating,
	now: number,
	{ days = 7, points = 12 } = {}
): Trend {
	const { history } = rating;
	const since = now - days * DAY_MS;
	const recent = history.findIndex((p) => p.at >= since);
	const before = recent <= 0 ? null : history[recent - 1]!.rating;
	const start = recent === 0 ? START_RATING : before;
	const change =
		recent === -1 || start === null ? null : Math.round(rating.rating) - Math.round(start);
	const shown = history.slice(-points).map((p) => p.rating);
	const first =
		history.length > points ? history[history.length - points - 1]!.rating : START_RATING;
	return {
		rating: rating.rating,
		games: rating.games,
		change,
		points: history.length ? [first, ...shown] : []
	};
}

export interface Rematch {
	readonly botId: string;
	readonly name: string;
	readonly face: FaceSpec;
	/** How the last game against this bot went. */
	readonly outcome: Exclude<Outcome, 'unfinished'>;
	/** That last game, whose side and clock a rematch keeps. */
	readonly game: GameRecord;
}

/** The bots played most recently, one entry each, with the last game against them. */
export function rematches(games: readonly GameRecord[], limit = 4): Rematch[] {
	const out: Rematch[] = [];
	for (const game of games) {
		if (out.length >= limit) break;
		if (!game.result || game.result.termination === 'aborted') continue;
		const row = summarize(game);
		const { opponent, outcome } = row;
		if (opponent.kind !== 'bot' || outcome === 'unfinished') continue;
		if (out.some((r) => r.botId === opponent.botId)) continue;
		out.push({
			botId: opponent.botId,
			name: opponent.name,
			face: botFace(opponent.botId, opponent.rating),
			outcome,
			game
		});
	}
	return out;
}

/** A line through the points in a `width` by `height` box, and the area under it. */
export function sparkline(
	points: readonly number[],
	width: number,
	height: number
): {
	readonly line: string;
	readonly area: string;
	readonly end: readonly [number, number];
} | null {
	if (points.length < 2) return null;
	const min = Math.min(...points);
	const max = Math.max(...points);
	const span = Math.max(max - min, 20);
	const mid = (max + min) / 2;
	const xy = points.map(
		(p, i) =>
			[
				Math.round((i / (points.length - 1)) * width * 10) / 10,
				Math.round((height / 2 - ((p - mid) / span) * height) * 10) / 10
			] as const
	);
	const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
	return { line, area: `${line}L${width} ${height}L0 ${height}Z`, end: xy.at(-1)! };
}
