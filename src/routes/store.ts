import * as storage from '#lib/store/index.ts';
import type { Store } from '#lib/store/index.ts';

let opened: Promise<Store | null> | undefined;

/**
 * The app's store, opened once. Resolves to null when storage is unavailable, such as in a
 * private window that blocks IndexedDB, so every page still renders without data.
 */
export function getStore(): Promise<Store | null> {
	opened ??= Promise.resolve()
		.then(() => storage.openStore())
		.catch(() => null);
	return opened;
}
