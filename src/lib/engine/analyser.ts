import type { Evaluation, Fen } from '#lib/chess/types.ts';
import type { Analyser, Engine } from './index.ts';

interface Entry {
	readonly evaluation: Evaluation;
	/** The MultiPV it was searched with: fewer lines than this means fewer legal moves. */
	readonly multiPv: number;
}

/** Positions kept; a game review touches a few hundred, browsing a few thousand at most. */
const CAPACITY = 4000;

export function createAnalyser(engine: Engine): Analyser {
	/** Per position, every result kept, in insertion order for eviction. */
	const cache = new Map<Fen, Entry[]>();
	const inFlight = new Map<string, Promise<Evaluation>>();
	let current: { readonly fen: Fen; readonly controller: AbortController } | undefined;

	const lookup = (fen: Fen, depth: number, multiPv: number) => {
		const hit = cache.get(fen)?.find((e) => e.evaluation.depth >= depth && e.multiPv >= multiPv);
		if (!hit) return undefined;
		const { evaluation } = hit;
		return { ...evaluation, lines: evaluation.lines.slice(0, multiPv) };
	};

	const store = (evaluation: Evaluation, multiPv: number) => {
		const entries = cache.get(evaluation.fen) ?? [];
		cache.delete(evaluation.fen);
		cache.set(evaluation.fen, [...entries, { evaluation, multiPv }]);
		if (cache.size > CAPACITY) cache.delete(cache.keys().next().value!);
	};

	return {
		evaluate(fen, { depth, multiPv = 1, signal }) {
			const hit = lookup(fen, depth, multiPv);
			if (hit) return Promise.resolve(hit);
			const key = `${multiPv} ${depth} ${fen}`;
			const pending = inFlight.get(key);
			if (pending) return pending;

			if (current?.fen !== fen) {
				current?.controller.abort();
				current = { fen, controller: new AbortController() };
			}
			const cancel = current.controller.signal;
			const promise = engine
				.search(
					{ fen, limit: { kind: 'depth', depth }, multiPv },
					{ signal: signal ? AbortSignal.any([cancel, signal]) : cancel }
				)
				.then((evaluation) => {
					store(evaluation, multiPv);
					return evaluation;
				})
				.finally(() => inFlight.delete(key));
			inFlight.set(key, promise);
			return promise;
		},
		cached(fen) {
			const entries = cache.get(fen);
			if (!entries) return undefined;
			return entries.reduce((a, b) => (b.evaluation.depth > a.evaluation.depth ? b : a)).evaluation;
		},
		dispose() {
			current?.controller.abort();
			cache.clear();
		}
	};
}
