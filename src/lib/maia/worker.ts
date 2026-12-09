/**
 * Runs Maia 3 off the page's thread. The first message names the model; each later one is an
 * input, answered with the move logits. The build emits onnxruntime's WebAssembly beside this
 * worker, and the runtime finds it there.
 */
import * as ort from 'onnxruntime-web/wasm';

/**
 * The most the runtime's memory grows to, in 64 KiB pages: 512 MiB, where the model runs in
 * about 60 MB. The runtime's build shares its memory, for threads it never starts here, and
 * asks for a 4 GiB maximum. A shared memory cannot move, so WebKit reserves its whole maximum
 * up front, and iOS has room for only three 4 GiB reservations in a page, which the engines
 * running beside Maia take first. A smaller maximum fits beside them.
 */
const MAX_PAGES = 8192;

WebAssembly.Memory = class extends WebAssembly.Memory {
	constructor(descriptor: WebAssembly.MemoryDescriptor) {
		const { shared, maximum = MAX_PAGES } = descriptor;
		super(shared ? { ...descriptor, maximum: Math.min(maximum, MAX_PAGES) } : descriptor);
	}
};

interface Init {
	readonly model: string;
}

interface Run {
	readonly id: number;
	readonly history: Float32Array;
	readonly elo: number;
	readonly opponentElo: number;
}

let session: Promise<ort.InferenceSession> | undefined;

self.onmessage = async ({ data }: MessageEvent<Init | Run>) => {
	if ('model' in data) {
		// One thread: a threaded runtime needs cross-origin isolation, and one runs a move in
		// tens of milliseconds.
		ort.env.wasm.numThreads = 1;
		ort.env.logLevel = 'error';
		session = ort.InferenceSession.create(data.model, {
			executionProviders: ['wasm'],
			graphOptimizationLevel: 'basic'
		});
		return;
	}
	try {
		const s = await session!;
		const out = await s.run({
			history: new ort.Tensor('float32', data.history, [1, 64, data.history.length / 64]),
			elo_self: new ort.Tensor('float32', new Float32Array([data.elo]), [1]),
			elo_oppo: new ort.Tensor('float32', new Float32Array([data.opponentElo]), [1])
		});
		const move = out.logits_move!.data as Float32Array;
		self.postMessage({ id: data.id, move }, { transfer: [move.buffer] });
	} catch (error) {
		self.postMessage({ id: data.id, error: String(error) });
	}
};
