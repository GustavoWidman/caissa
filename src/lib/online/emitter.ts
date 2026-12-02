type Listener = (...args: never[]) => void;

/** A minimal typed event emitter. */
export class Emitter<Events extends Record<string, Listener>> {
	readonly #listeners = new Map<keyof Events, Set<Listener>>();

	/** Adds a listener and returns the function that removes it. */
	on<K extends keyof Events>(event: K, listener: Events[K]): () => void {
		let set = this.#listeners.get(event);
		if (!set) this.#listeners.set(event, (set = new Set()));
		set.add(listener);
		return () => void set.delete(listener);
	}

	protected emit<K extends keyof Events>(event: K, ...args: Parameters<Events[K]>): void {
		for (const listener of [...(this.#listeners.get(event) ?? [])])
			(listener as (...a: Parameters<Events[K]>) => void)(...args);
	}
}
