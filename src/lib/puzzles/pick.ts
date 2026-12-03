import type { Band, Catalog } from './catalog.ts';
import type { Puzzle } from './index.ts';

export interface Deal {
	/** The player's puzzle rating. */
	readonly rating: number;
	/** The theme to train, or null for a mix. */
	readonly theme: string | null;
	/** The puzzles already dealt, which never come again. */
	readonly played: ReadonlySet<string>;
	/** In [0, 1), as Math.random. */
	readonly random: () => number;
}

/**
 * How far from the player's rating a puzzle may be, widened in turn until one fits. The first
 * reaches one band, or two within 25 points of a band's edge, so a first visit loads one shard
 * or two; a band holds about a thousand puzzles within 25 points of any rating in it.
 */
export const WINDOWS: readonly number[] = [25, 50, 100, 200, 400, 800, 1600, 3200];

const distance = (band: Band, rating: number) =>
	rating < band.min ? band.min - rating : rating >= band.max ? rating - band.max + 1 : 0;

/** The bands with puzzles within `window` points of `rating` that hold the theme, nearest first. */
export function bandsWithin(
	catalog: Catalog,
	rating: number,
	window: number,
	theme: string | null
): Band[] {
	const index = theme === null ? -1 : catalog.themes.indexOf(theme);
	if (theme !== null && index < 0) return [];
	return catalog.bands
		.filter((b) => b.min <= rating + window && b.max > rating - window)
		.filter((b) => (index < 0 ? b.count : b.themes[index]!) > 0)
		.sort((a, b) => distance(a, rating) - distance(b, rating) || a.min - b.min);
}

/** A puzzle at random among the unplayed ones with the theme within `window` of the rating. */
export function pickFrom(
	puzzles: readonly Puzzle[],
	deal: Deal,
	window: number
): Puzzle | undefined {
	const fits = puzzles.filter(
		(p) =>
			Math.abs(p.rating - deal.rating) <= window &&
			!deal.played.has(p.id) &&
			(deal.theme === null || p.themes.includes(deal.theme))
	);
	return fits[Math.floor(deal.random() * fits.length)];
}

/** No puzzle could be dealt because a shard that might hold one failed to load. */
export class ShardsUnavailable extends Error {
	override readonly name = 'ShardsUnavailable';
}

/**
 * The next puzzle: one near the player's rating, from as few shards as that takes. Each wider
 * window loads only the bands it reaches. Undefined once every puzzle of the theme was played.
 */
export async function nextPuzzle(
	catalog: Catalog,
	load: (band: Band) => Promise<readonly Puzzle[]>,
	deal: Deal
): Promise<Puzzle | undefined> {
	let failed: unknown;
	for (const window of WINDOWS) {
		const shards = await Promise.allSettled(
			bandsWithin(catalog, deal.rating, window, deal.theme).map(load)
		);
		const puzzles: Puzzle[] = [];
		for (const shard of shards)
			if (shard.status === 'fulfilled') puzzles.push(...shard.value);
			else failed = shard.reason;
		const found = pickFrom(puzzles, deal, window);
		if (found) return found;
	}
	if (failed !== undefined)
		throw new ShardsUnavailable('puzzles could not load', { cause: failed });
	return undefined;
}
