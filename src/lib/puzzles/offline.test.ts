import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAZY_CACHE } from '#lib/shell/caches.ts';
import type { Band } from './catalog.ts';
import { OfflinePuzzles } from './offline.svelte.ts';

const band = (min: number, bytes: number): Band => ({
	min,
	max: min + 100,
	file: `${min}.json`,
	count: 10,
	bytes,
	themes: []
});
const BANDS = [band(1000, 100), band(1100, 200), band(1200, 400)];

/** The browser's caches, holding the given pathnames in the lazy cache. */
function fakeCaches(held: string[]) {
	const entries = new Map(held.map((key) => [key, new Response('{}')]));
	const cache = {
		match: async (key: string) => entries.get(key),
		put: async (key: string, response: Response) => void entries.set(key, response)
	};
	vi.stubGlobal('caches', {
		open: async (name: string) => {
			if (name !== LAZY_CACHE) throw new Error(`unexpected cache ${name}`);
			return cache;
		}
	});
	return entries;
}

/** A server answering every shard, except those it is told to fail. */
function fakeFetch(failing: string[] = []) {
	const fetched: string[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			fetched.push(url);
			return failing.includes(url)
				? new Response('', { status: 503 })
				: new Response('{"puzzles":[]}');
		})
	);
	return fetched;
}

beforeEach(() => vi.stubGlobal('navigator', { serviceWorker: {} }));
afterEach(() => vi.unstubAllGlobals());

describe('OfflinePuzzles', () => {
	it('counts the bytes of the shards the cache already holds', async () => {
		fakeCaches(['/lichess-puzzles/1100.json']);
		const offline = new OfflinePuzzles(BANDS);
		await offline.check();
		expect(offline.state).toEqual({ kind: 'idle', saved: 200 });
	});

	it('is saved once the cache holds every shard', async () => {
		fakeCaches(BANDS.map((b) => `/lichess-puzzles/${b.file}`));
		const offline = new OfflinePuzzles(BANDS);
		await offline.check();
		expect(offline.state).toEqual({ kind: 'saved' });
	});

	it('is unsupported without a service worker', async () => {
		fakeCaches([]);
		vi.stubGlobal('navigator', {});
		const offline = new OfflinePuzzles(BANDS);
		await offline.check();
		expect(offline.state).toEqual({ kind: 'unsupported' });
	});

	it('downloads only the missing shards into the cache', async () => {
		const cached = fakeCaches(['/lichess-puzzles/1100.json']);
		const fetched = fakeFetch();
		const offline = new OfflinePuzzles(BANDS);
		await offline.check();
		await offline.download();

		expect(fetched.toSorted()).toEqual([
			'/lichess-puzzles/1000.json',
			'/lichess-puzzles/1200.json'
		]);
		expect([...cached.keys()].toSorted()).toEqual([
			'/lichess-puzzles/1000.json',
			'/lichess-puzzles/1100.json',
			'/lichess-puzzles/1200.json'
		]);
		expect(offline.state).toEqual({ kind: 'saved' });
		await offline.check();
		expect(offline.state).toEqual({ kind: 'saved' });
	});

	it('leaves a failed download failed, and a second one fetches only the rest', async () => {
		fakeCaches([]);
		fakeFetch(['/lichess-puzzles/1200.json']);
		const offline = new OfflinePuzzles(BANDS);
		await offline.check();
		await offline.download();
		expect(offline.state).toEqual({ kind: 'failed', saved: 300 });

		const fetched = fakeFetch();
		await offline.download();
		expect(fetched).toEqual(['/lichess-puzzles/1200.json']);
		expect(offline.state).toEqual({ kind: 'saved' });
	});

	it('reports progress while it downloads', async () => {
		fakeCaches([]);
		fakeFetch();
		const offline = new OfflinePuzzles(BANDS);
		await offline.check();
		const download = offline.download();
		expect(offline.state.kind).toBe('downloading');
		await download;
		expect(offline.state).toEqual({ kind: 'saved' });
	});
});
