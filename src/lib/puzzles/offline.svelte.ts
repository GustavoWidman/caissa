import { LAZY_CACHE } from '#lib/shell/caches.ts';
import { CATALOG, SHARDS, type Band } from './catalog.ts';

/**
 * Whether every puzzle shard is on this device. `saved` counts the bytes of the shards already
 * in the cache, those a download fetched and those the service worker kept from play.
 */
export type OfflineState =
	| { readonly kind: 'unsupported' }
	| { readonly kind: 'checking' }
	| { readonly kind: 'idle'; readonly saved: number }
	| { readonly kind: 'downloading'; readonly saved: number }
	| { readonly kind: 'failed'; readonly saved: number }
	| { readonly kind: 'saved' };

/** How many shards a download fetches at once. */
const AT_ONCE = 3;

/**
 * Saves every puzzle shard into the cache the service worker answers them from, so all the
 * puzzles play offline. The page writes the cache itself: a page the service worker does not
 * control yet fetches past it, and nothing it fetches would be kept.
 */
export class OfflinePuzzles {
	state = $state<OfflineState>({ kind: 'checking' });
	/** The size of every shard together. */
	readonly bytes: number;
	readonly puzzles: number;

	constructor(readonly bands: readonly Band[]) {
		this.bytes = bands.reduce((sum, b) => sum + b.bytes, 0);
		this.puzzles = bands.reduce((sum, b) => sum + b.count, 0);
	}

	/** Reads how much of the set the cache holds. */
	async check(): Promise<void> {
		if (this.#downloading()) return;
		if (!supported()) {
			this.state = { kind: 'unsupported' };
			return;
		}
		let missing: Band[];
		try {
			missing = await this.#missing(await caches.open(LAZY_CACHE));
		} catch {
			this.state = { kind: 'unsupported' };
			return;
		}
		// A download started while the cache was read reports its own progress.
		if (this.#downloading()) return;
		const saved = this.bytes - sum(missing);
		this.state = missing.length === 0 ? { kind: 'saved' } : { kind: 'idle', saved };
	}

	/** Fetches the shards the cache lacks, a few at a time. Run again, it fetches what is left. */
	async download(): Promise<void> {
		const { state } = this;
		if (state.kind === 'downloading' || state.kind === 'unsupported') return;
		let saved = 'saved' in state ? state.saved : 0;
		this.state = { kind: 'downloading', saved };
		let failed = false;
		try {
			const cache = await caches.open(LAZY_CACHE);
			const queue = await this.#missing(cache);
			saved = this.bytes - sum(queue);
			this.state = { kind: 'downloading', saved };
			const fetchNext = async () => {
				for (let band = queue.shift(); band && !failed; band = queue.shift()) {
					try {
						await save(cache, band);
						saved += band.bytes;
						this.state = { kind: 'downloading', saved };
					} catch {
						failed = true;
					}
				}
			};
			await Promise.all(Array.from({ length: AT_ONCE }, fetchNext));
		} catch {
			failed = true;
		}
		this.state = failed ? { kind: 'failed', saved } : { kind: 'saved' };
	}

	#downloading(): boolean {
		return this.state.kind === 'downloading';
	}

	async #missing(cache: Cache): Promise<Band[]> {
		const held = await Promise.all(this.bands.map((b) => cache.match(url(b))));
		return this.bands.filter((_, i) => !held[i]);
	}
}

function supported(): boolean {
	return (
		typeof caches !== 'undefined' &&
		typeof navigator !== 'undefined' &&
		'serviceWorker' in navigator
	);
}

/** A shard's key, the pathname the service worker looks it up by. */
const url = (band: Band) => `${SHARDS}${band.file}`;

const sum = (bands: readonly Band[]) => bands.reduce((total, b) => total + b.bytes, 0);

async function save(cache: Cache, band: Band): Promise<void> {
	const response = await fetch(url(band));
	if (!response.ok) throw new Error(`${url(band)}: HTTP ${response.status}`);
	await cache.put(url(band), response);
}

export const offlinePuzzles = new OfflinePuzzles(CATALOG.bands);
