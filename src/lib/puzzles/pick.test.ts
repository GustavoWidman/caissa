import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG, countOf, parseShard, shardLoader, type Band, type Catalog } from './catalog.ts';
import { puzzleAt } from './fixtures.ts';
import type { Puzzle } from './index.ts';
import { ShardsUnavailable, bandsWithin, nextPuzzle, pickFrom } from './pick.ts';

const THEMES = ['fork', 'pin', 'mateIn1'];

/** Bands from 1000 to 2000; the 1300 band has no pins, and none has mate in 1 above 1100. */
const catalog: Catalog = {
	source: CATALOG.source,
	themes: THEMES,
	bands: Array.from({ length: 10 }, (_, i) => {
		const min = 1000 + 100 * i;
		return {
			min,
			max: min + 100,
			file: `${min}.json`,
			count: 4,
			bytes: 1000,
			themes: [min === 1300 ? 4 : 2, min === 1300 ? 0 : 2, min <= 1100 ? 1 : 0]
		};
	})
};

/** Four puzzles a band, from 10 to 85 points in: forks and pins, and mates in 1 low down. */
function shard(band: Band): Puzzle[] {
	return [0, 1, 2, 3].map((i) => {
		const pin = i % 2 === 1 && band.min !== 1300;
		const mate = i === 0 && band.min <= 1100;
		return puzzleAt(`${band.min}-${i}`, band.min + 10 + 25 * i, [
			pin ? 'pin' : 'fork',
			...(mate ? ['mateIn1'] : [])
		]);
	});
}

/** A loader that records the bands it was asked for and fails for those in `down`. */
function recorder(down: readonly number[] = []) {
	const asked: number[] = [];
	const load = async (band: Band) => {
		asked.push(band.min);
		if (down.includes(band.min)) throw new Error('offline');
		return shard(band);
	};
	return { asked, load };
}

const deal = (rating: number, extra: Partial<Parameters<typeof pickFrom>[1]> = {}) => ({
	rating,
	theme: null,
	played: new Set<string>(),
	random: () => 0,
	...extra
});

describe('bandsWithin', () => {
	it('reaches the band of the rating, and its neighbour near an edge', () => {
		expect(bandsWithin(catalog, 1540, 25, null).map((b) => b.min)).toEqual([1500]);
		expect(bandsWithin(catalog, 1580, 50, null).map((b) => b.min)).toEqual([1500, 1600]);
		expect(bandsWithin(catalog, 1520, 50, null).map((b) => b.min)).toEqual([1500, 1400]);
	});

	it('orders wider reaches nearest first', () => {
		expect(bandsWithin(catalog, 1550, 200, null).map((b) => b.min)).toEqual([
			1500, 1600, 1400, 1700, 1300
		]);
	});

	it('skips bands without the theme, and every band for a theme it does not know', () => {
		expect(bandsWithin(catalog, 1350, 100, 'pin').map((b) => b.min)).toEqual([1400, 1200]);
		expect(bandsWithin(catalog, 1350, 100, 'zugzwang')).toEqual([]);
	});

	it('reaches the end bands from ratings past them', () => {
		expect(bandsWithin(catalog, 600, 400, null).map((b) => b.min)).toEqual([1000]);
		expect(bandsWithin(catalog, 2300, 400, null).map((b) => b.min)).toEqual([1900]);
	});
});

describe('nextPuzzle', () => {
	it('loads one shard for a rating in the middle of a band', async () => {
		const { asked, load } = recorder();
		const puzzle = await nextPuzzle(catalog, load, deal(1540));
		expect(asked).toEqual([1500]);
		expect(Math.abs(puzzle!.rating - 1540)).toBeLessThanOrEqual(25);
	});

	it('deals a theme, and only unplayed puzzles', async () => {
		const { load } = recorder();
		const pin = await nextPuzzle(catalog, load, deal(1550, { theme: 'pin' }));
		expect(pin!.themes).toContain('pin');
		const played = new Set(['1500-1', '1500-2', '1500-3']);
		const next = await nextPuzzle(catalog, load, deal(1550, { played }));
		expect(next!.id).toBe('1500-0');
	});

	it('widens to further bands once the near ones are played out', async () => {
		const { asked, load } = recorder();
		const played = new Set([0, 1, 2, 3].map((i) => `1500-${i}`));
		const puzzle = await nextPuzzle(catalog, load, deal(1550, { played }));
		expect(puzzle!.id.startsWith('1500')).toBe(false);
		expect(asked[0]).toBe(1500);
		expect(new Set(asked).size).toBeLessThanOrEqual(3);
	});

	it('goes as far as it takes for a theme the near bands lack', async () => {
		const { asked, load } = recorder();
		const mate = await nextPuzzle(catalog, load, deal(1850, { theme: 'mateIn1' }));
		expect(mate!.themes).toContain('mateIn1');
		expect(asked).not.toContain(1800);
	});

	it('picks at random among the puzzles that fit', async () => {
		const { load } = recorder();
		const low = await nextPuzzle(catalog, load, deal(1550, { random: () => 0 }));
		const high = await nextPuzzle(catalog, load, deal(1550, { random: () => 0.99 }));
		expect(low!.id).not.toBe(high!.id);
	});

	it('deals from a shard it has while the nearer ones fail to load', async () => {
		const { load } = recorder([1600, 1700]);
		const puzzle = await nextPuzzle(catalog, load, deal(1650));
		expect(puzzle!.id.startsWith('1500')).toBe(true);
	});

	it('says the shards are unavailable when nothing loads', async () => {
		const { load } = recorder(catalog.bands.map((b) => b.min));
		await expect(nextPuzzle(catalog, load, deal(1500))).rejects.toBeInstanceOf(ShardsUnavailable);
	});

	it('is undefined once every puzzle of the theme has been played', async () => {
		const { load } = recorder();
		const played = new Set(['1000-0', '1100-0']);
		expect(await nextPuzzle(catalog, load, deal(1500, { theme: 'mateIn1', played }))).toBe(
			undefined
		);
	});
});

describe('shardLoader', () => {
	it('fetches each shard once, and again after a failure', async () => {
		const urls: string[] = [];
		let fail = true;
		const load = shardLoader(catalog, async (url) => {
			urls.push(url);
			if (fail) throw new Error('offline');
			return JSON.stringify({ puzzles: [] });
		});
		const band = catalog.bands[0]!;
		await expect(load(band)).rejects.toThrow('offline');
		fail = false;
		await load(band);
		await load(band);
		expect(urls).toEqual(['/lichess-puzzles/1000.json', '/lichess-puzzles/1000.json']);
	});
});

describe('the shipped puzzle set', () => {
	const read = (band: Band) =>
		parseShard(
			CATALOG,
			readFileSync(
				resolve(import.meta.dirname, '../../../static/lichess-puzzles', band.file),
				'utf8'
			)
		);

	it('covers 400 to 3000 in bands that meet', () => {
		const bands = CATALOG.bands;
		expect(bands[0]!.min).toBe(400);
		expect(bands.at(-1)!.max).toBe(3000);
		for (let i = 1; i < bands.length; i++) expect(bands[i]!.min).toBe(bands[i - 1]!.max);
	});

	it('holds in each shard the puzzles and themes the catalog lists', () => {
		for (const band of CATALOG.bands) {
			const puzzles = read(band);
			expect(puzzles).toHaveLength(band.count);
			for (const p of puzzles) {
				expect(p.rating).toBeGreaterThanOrEqual(band.min);
				expect(p.rating).toBeLessThan(band.max);
			}
			const counts = CATALOG.themes.map((t) => puzzles.filter((p) => p.themes.includes(t)).length);
			expect(counts).toEqual(band.themes);
		}
	});

	it('counts the puzzles of a theme and of the mix', () => {
		const all = CATALOG.bands.reduce((sum, b) => sum + b.count, 0);
		expect(countOf(CATALOG, null)).toBe(all);
		expect(countOf(CATALOG, 'fork')).toBeGreaterThan(1000);
		expect(countOf(CATALOG, 'noSuchTheme')).toBe(0);
	});
});
