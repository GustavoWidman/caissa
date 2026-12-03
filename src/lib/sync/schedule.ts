import type { Store } from '#lib/store/index.ts';
import { link, sync } from './engine.ts';

/** How long after a write on this device it syncs, so a run of moves goes in one push. */
const AFTER_WRITE_MS = 3_000;
/** How often it syncs while the app is in view. */
const EVERY_MS = 5 * 60_000;
/** One tab at a time syncs under this Web Lock. */
const LOCK = 'caissa-sync';

/** What a test reaches through `window.caissaSync`, in place of the account screens. */
export interface SyncHook {
	/** Turns sync on with the account's key, creating the account when the server lacks it. */
	link(key: string, invite?: string): Promise<void>;
}

/**
 * Syncs the app's store with its account: at launch, when the device comes back online, when
 * the app comes back into view, a few seconds after a write, and every few minutes while the
 * app is in view. A run with no account set up does nothing. Returns the function that stops it.
 */
export function startSync(store: Store, origin = location.origin): () => void {
	const options = { store, origin };
	let running: Promise<void> | undefined;
	let again = false;

	async function once() {
		const run = () => sync(options).catch(() => undefined);
		await (navigator.locks ? navigator.locks.request(LOCK, run) : run());
	}

	/** Syncs now, or once more after the run under way. */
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

	const hook: SyncHook = {
		async link(key, invite) {
			await link(options, key, invite);
			await now();
		}
	};
	Object.assign(window, { caissaSync: hook });

	void now();

	return () => {
		stop.abort();
		clearInterval(every);
		clearTimeout(soon);
		unwatch();
	};
}
