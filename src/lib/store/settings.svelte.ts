import { openStore, type Settings, type Store } from './index.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import { SETTINGS_RECORD, applySettings, settingsChange } from './records.ts';

export { DEFAULT_ASSISTS, DEFAULT_SETTINGS } from './defaults.ts';

/**
 * The app's settings. Screens read `settings.current` and write through `update`. It reloads
 * whenever the stored settings change, from another tab or from a sync.
 */
class SettingsState {
	current = $state<Settings>(DEFAULT_SETTINGS);
	#store: Store | undefined;
	#unwatch: (() => void) | undefined;
	/** Counts updates, so that a reload begun before one does not undo it on screen. */
	#updates = 0;

	/**
	 * Saves only the fields, and the assists, that differ from `current`, so the others keep
	 * whatever was stored since `current` last loaded.
	 */
	update(patch: Partial<Omit<Settings, 'updatedAt'>>) {
		const change = settingsChange(this.current, patch);
		if (Object.keys(change).length === 0) return;
		this.#updates++;
		this.current = applySettings(this.current, change, Date.now());
		// IndexedDB cannot clone a reactive proxy, so it gets a plain copy.
		void this.#store?.settings.put($state.snapshot(change));
	}

	async load(store: Store) {
		this.#unwatch?.();
		this.#store = store;
		this.#unwatch = store.watch((keys) => {
			if (keys.includes(SETTINGS_RECORD)) void this.#reload(store);
		});
		await this.#reload(store);
	}

	async #reload(store: Store) {
		const updates = this.#updates;
		const stored = await store.settings.get();
		// An update since then reloads again once its write lands.
		if (updates === this.#updates) this.current = stored;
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
