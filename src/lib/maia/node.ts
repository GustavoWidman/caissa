/**
 * Maia for Bun and Node, in-process, over the same onnxruntime WebAssembly build the browser
 * runs, so tests and scripts see the browser's numbers.
 */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import * as ort from 'onnxruntime-web';
import { maiaOver, MAIA_MODEL, type Maia } from './index.ts';

const ROOT = resolve(import.meta.dirname, '../../..');

export async function createNodeMaia(): Promise<Maia> {
	ort.env.wasm.numThreads = 1;
	ort.env.logLevel = 'error';
	const session = await ort.InferenceSession.create(
		await readFile(join(ROOT, 'static', MAIA_MODEL)),
		{ executionProviders: ['wasm'], graphOptimizationLevel: 'basic' }
	);
	return maiaOver(
		async (history, elo, opponentElo) => {
			const out = await session.run({
				history: new ort.Tensor('float32', history, [1, 64, history.length / 64]),
				elo_self: new ort.Tensor('float32', new Float32Array([elo]), [1]),
				elo_oppo: new ort.Tensor('float32', new Float32Array([opponentElo]), [1])
			});
			return { move: out.logits_move!.data as Float32Array };
		},
		() => void session.release()
	);
}
