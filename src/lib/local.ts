/**
 * Writes to local storage, which holds conveniences only. A refused write, as in a private
 * window or on a full disk, loses the convenience and nothing else. Null removes the key.
 */
export function writeLocal(key: string, value: string | null): void {
	try {
		if (value === null) localStorage.removeItem(key);
		else localStorage.setItem(key, value);
	} catch {}
}

/** Reads JSON from local storage, or undefined when it is missing, unreadable or refused. */
export function readLocalJson(key: string): unknown {
	try {
		const text = localStorage.getItem(key);
		return text === null ? undefined : JSON.parse(text);
	} catch {
		return undefined;
	}
}
