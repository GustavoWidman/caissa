import type { Store } from '#lib/store/index.ts';
import { sync } from './engine.ts';

/** How long after a write on this device it syncs, so a run of moves goes in one push. */
const AFTER_WRITE_MS = 3_000;
/** How often it syncs while the app is in view. */
const EVERY_MS = 5 * 60_000;
/** One tab at a time syncs, or changes the account, under this Web Lock. */
const LOCK = 'caissa-sync';

export interface Scheduler {
	/** Syncs now, or once more after the run under way. */
	now(): Promise<void>;
	/**
	 * Runs `task` while no sync runs in any tab, as anything that changes the account or clears
	 * the device must, so that no run writes the old account's records after it.
	 */
	alone<T>(task: () => Promise<T>): Promise<T>;
	stop(): void;
}

export interface SyncEvents {
	onstart(): void;
	/** A run ended, with what stopped it, or null when it synced. */
	onend(error: unknown): void;
}

/**
 * Syncs the app's store with its account: at launch, when the device comes back online, when
 * the app comes back into view, a few seconds after a write, and every few minutes while the
 * app is in view. A run with no account set up does nothing.
 */
export function startSync(store: Store, events: SyncEvents, origin = location.origin): Scheduler {
	const options = { store, origin };
	let queue: Promise<unknown> = Promise.resolve();
	let running: Promise<void> | undefined;
	let again = false;

	function alone<T>(task: () => Promise<T>): Promise<T> {
		const locked = () => (navigator.locks ? navigator.locks.request(LOCK, task) : task());
		const result = queue.then(locked, locked);
		queue = result.catch(() => undefined);
		return result;
	}

	async function once() {
		events.onstart();
		try {
			await alone(() => sync(options));
			events.onend(null);
		} catch (error) {
			events.onend(error);
		}
	}

	function now(): Promise<void> {
		if (running) {
			again = true;
			return running;
		}
		running = (async () => {
			try {
				do {
					again = false;
					if (await store.sync.account.get()) await once();
				} while (again);
			} finally {
				running = undefined;
			}
		})();
		return running;
	}

	const stop = new AbortController();
	const { signal } = stop;
	const visible = () => document.visibilityState === 'visible';
	window.addEventListener('online', () => void now(), { signal });
	document.addEventListener('visibilitychange', () => visible() && void now(), { signal });
	const every = setInterval(() => visible() && void now(), EVERY_MS);

	let soon: ReturnType<typeof setTimeout> | undefined;
	// A sync announces the records it writes too; those wait for no push.
	const unwatch = store.watch(() => {
		clearTimeout(soon);
		soon = setTimeout(async () => {
			if ((await store.sync.pending()).length) void now();
		}, AFTER_WRITE_MS);
	});

	void now();

	return {
		now,
		alone,
		stop() {
			stop.abort();
			clearInterval(every);
			clearTimeout(soon);
			unwatch();
		}
	};
}
