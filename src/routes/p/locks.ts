/**
 * One tab at a time plays a room: two would each open a link as the same player, and each
 * would answer the other side with its own copy of the game. A tab holds the room's Web Lock
 * for as long as it shows the room, and hands it from the page that made the room to the
 * room's own page, since both are the same document.
 */

const held = new Map<string, () => void>();

/**
 * Takes the lock on room `name` for this tab: true once it holds it, false when another tab
 * does. With `wait`, waits for the other tab to let go instead, until `wait` aborts. A browser
 * without Web Locks guards nothing and always gets it.
 */
export function lockRoom(name: string, wait?: AbortSignal): Promise<boolean> {
	if (held.has(name)) return Promise.resolve(true);
	if (typeof navigator === 'undefined' || !navigator.locks) return Promise.resolve(true);
	return new Promise((resolve) => {
		const options: LockOptions = wait ? { signal: wait } : { ifAvailable: true };
		navigator.locks
			.request(`room:${name}`, options, (lock) => {
				if (!lock) return resolve(false);
				return new Promise<void>((release) => {
					held.set(name, release);
					resolve(true);
				});
			})
			.catch(() => resolve(false));
	});
}

/** Lets go of this tab's lock on room `name`, if it holds it. */
export function releaseRoom(name: string): void {
	held.get(name)?.();
	held.delete(name);
}
