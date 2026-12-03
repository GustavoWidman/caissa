import { maiaOver, MAIA_MODEL, type Maia } from './index.ts';

/**
 * Maia in a web worker. The model and the runtime load on first use, and the service worker
 * keeps them for offline play.
 */
export function createMaia(): Maia {
	const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
	worker.postMessage({ model: `/${MAIA_MODEL}` });
	const waiting = new Map<number, { ok: (r: Reply) => void; fail: (e: Error) => void }>();
	type Reply = { move: Float32Array };
	let next = 0;
	/** Set once the worker fails to start, which leaves it unable to answer. */
	let broken: Error | undefined;
	worker.onmessage = ({ data }) => {
		const pending = waiting.get(data.id);
		waiting.delete(data.id);
		if (data.error) pending?.fail(new Error(`maia failed: ${data.error}`));
		else pending?.ok(data);
	};
	worker.onerror = (event) => {
		broken = new Error(`maia failed: ${event.message || 'its worker did not start'}`);
		for (const { fail } of waiting.values()) fail(broken);
		waiting.clear();
	};
	return maiaOver(
		(history, elo, opponentElo) =>
			new Promise<Reply>((ok, fail) => {
				if (broken) return fail(broken);
				const id = next++;
				waiting.set(id, { ok, fail });
				worker.postMessage({ id, history, elo, opponentElo }, [history.buffer]);
			}),
		() => worker.terminate()
	);
}
