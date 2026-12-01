import { openStore, type Settings, type Store } from './index.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';

export { DEFAULT_ASSISTS, DEFAULT_SETTINGS } from './defaults.ts';

/** The app's settings. Screens read `settings.current` and write through `update`. */
class SettingsState {
	current = $state<Settings>(DEFAULT_SETTINGS);
	#store: Store | undefined;

	update(patch: Partial<Omit<Settings, 'updatedAt'>>) {
		this.current = { ...this.current, ...patch, updatedAt: Date.now() };
		// IndexedDB cannot clone the reactive proxy, so it gets a plain copy.
		void this.#store?.settings.put($state.snapshot(this.current));
	}

	async load(store: Store) {
		this.current = await store.settings.get();
		this.#store = store;
	}
}

export const settings = new SettingsState();

/**
 * Loads the saved settings and saves every later `update`. The root layout calls it once at
 * startup. Calling it again, as after an import, reloads what is stored.
 */
export async function initSettings(): Promise<void> {
	await settings.load(await openStore());
}
