import type { Evaluation } from '#lib/chess/types.ts';
import type { Engine, EnginePool, SearchOptions, SearchRequest } from './index.ts';

interface Job {
	readonly request: SearchRequest;
	readonly options: SearchOptions;
	readonly resolve: (evaluation: Evaluation) => void;
	readonly reject: (reason: unknown) => void;
}

/** Spreads searches over several engines: each search goes to the next idle engine. */
export function poolOf(engines: readonly Engine[]): EnginePool {
	const idle = [...engines];
	const queue: Job[] = [];

	const pump = () => {
		while (idle.length && queue.length) {
			const job = queue.shift()!;
			const engine = idle.pop()!;
			engine
				.search(job.request, job.options)
				.then(job.resolve, job.reject)
				.finally(() => {
					idle.push(engine);
					pump();
				});
		}
	};

	return {
		size: engines.length,
		search(request, options = {}) {
			return new Promise((resolve, reject) => {
				const { signal } = options;
				if (signal?.aborted) return reject(signal.reason);
				const job: Job = { request, options, resolve, reject };
				signal?.addEventListener(
					'abort',
					() => {
						const waiting = queue.indexOf(job);
						if (waiting < 0) return;
						queue.splice(waiting, 1);
						reject(signal.reason);
					},
					{ once: true }
				);
				queue.push(job);
				pump();
			});
		},
		dispose() {
			for (const engine of engines) engine.dispose();
		}
	};
}
