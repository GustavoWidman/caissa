import { isUci, parseFenText } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import data from './catalog.json';
import type { Puzzle, PuzzleId } from './index.ts';

/** One shard: the puzzles rated from `min` up to `max`. */
export interface Band {
	readonly min: number;
	readonly max: number;
	/** The shard's file name under SHARDS. */
	readonly file: string;
	readonly count: number;
	/** The shard's size as served before compression, as a cache holds it. */
	readonly bytes: number;
	/** How many of its puzzles carry each theme, in the order of the catalog's `themes`. */
	readonly themes: readonly number[];
}

/** The puzzle set scripts/puzzles.ts builds: its source, its themes and its shards. */
export interface Catalog {
	readonly source: {
		readonly name: string;
		readonly url: string;
		readonly license: string;
		/** The date of the database the set was drawn from. */
		readonly snapshot: string;
		/** How many puzzles that database held. */
		readonly puzzles: number;
	};
	readonly themes: readonly string[];
	readonly bands: readonly Band[];
}

export const CATALOG: Catalog = data;

/** Where the shards are served. The service worker keeps them once fetched. */
export const SHARDS = '/lichess-puzzles/';

/** A shard's row: id, FEN, moves, rating, deviation and the indices of its themes. */
type Row = [string, string, string, number, number, number[]];

/** The puzzles of a shard, read from its JSON. Throws on a row that is not a puzzle. */
export function parseShard(catalog: Catalog, text: string): Puzzle[] {
	const { puzzles } = JSON.parse(text) as { puzzles: Row[] };
	return puzzles.map(([id, fenText, movesText, rating, deviation, themes]) => {
		const fen = parseFenText(fenText);
		const moves = movesText.split(' ');
		if (!fen || moves.length < 2 || !moves.every(isUci)) throw new Error(`bad puzzle ${id}`);
		return {
			id: id as PuzzleId,
			fen,
			moves: moves as Uci[],
			rating,
			deviation,
			themes: themes.map((i) => catalog.themes[i] ?? '')
		};
	});
}

/**
 * Loads bands' shards over `fetch`, each once per page: a failed load is tried again on the
 * next call, as once the network is back.
 */
export function shardLoader(
	catalog: Catalog = CATALOG,
	fetchText: (url: string) => Promise<string> = async (url) => {
		const res = await fetch(url);
		if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
		return res.text();
	}
): (band: Band) => Promise<readonly Puzzle[]> {
	const loaded = new Map<string, Promise<readonly Puzzle[]>>();
	return (band) => {
		let shard = loaded.get(band.file);
		if (!shard) {
			shard = fetchText(`${SHARDS}${band.file}`).then((text) => parseShard(catalog, text));
			shard.catch(() => loaded.delete(band.file));
			loaded.set(band.file, shard);
		}
		return shard;
	};
}

/** How many puzzles of the theme the set holds, or all of them for a mix. */
export function countOf(catalog: Catalog, theme: string | null): number {
	const index = theme === null ? -1 : catalog.themes.indexOf(theme);
	if (theme !== null && index < 0) return 0;
	return catalog.bands.reduce((sum, b) => sum + (index < 0 ? b.count : b.themes[index]!), 0);
}
