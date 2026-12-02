import { maiaOver, MAIA_MODEL, MAIA_RUNTIME, type Maia } from './index.ts';

/**
 * Maia in a web worker. The model and the runtime load on first use, and the service worker
 * keeps them for offline play.
 */
export function createMaia(): Maia {
	const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
	worker.postMessage({ model: `/${MAIA_MODEL}`, runtime: `/${MAIA_RUNTIME}` });
	const waiting = new Map<number, { ok: (r: Reply) => void; fail: (e: Error) => void }>();
	type Reply = { move: Float32Array };
	let next = 0;
	worker.onmessage = ({ data }) => {
		const pending = waiting.get(data.id);
		waiting.delete(data.id);
		if (data.error) pending?.fail(new Error(`maia failed: ${data.error}`));
		else pending?.ok(data);
	};
	worker.onerror = (event) => {
		for (const { fail } of waiting.values()) fail(new Error(`maia failed: ${event.message}`));
		waiting.clear();
	};
	return maiaOver(
		(history, elo, opponentElo) =>
			new Promise<Reply>((ok, fail) => {
				const id = next++;
				waiting.set(id, { ok, fail });
				worker.postMessage({ id, history, elo, opponentElo }, [history.buffer]);
			}),
		() => worker.terminate()
	);
}
