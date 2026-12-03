/**
 * Runs Maia 3 off the page's thread. The first message names the model; each later one is an
 * input, answered with the move logits. The build emits onnxruntime's WebAssembly beside this
 * worker, and the runtime finds it there.
 */
import * as ort from 'onnxruntime-web/wasm';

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
