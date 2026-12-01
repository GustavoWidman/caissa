/**
 * The engine for Node and Bun, over the `stockfish` npm package, so tests and scripts run the
 * same Stockfish 19 lite the browser runs. Each engine lives in its own worker thread: the
 * package keeps one engine per module instance, and a thread keeps the search off the caller's
 * event loop so `stop` arrives while it runs.
 */
import { Worker } from 'node:worker_threads';
import type { Engine, EngineInfo } from './index.ts';
import { startEngine } from './uci-engine.ts';

const THREAD = `
const { parentPort, workerData } = require('node:worker_threads');
const { createRequire } = require('node:module');
const engine = createRequire(workerData)('stockfish')('lite-single', (line) => parentPort.postMessage(line));
parentPort.on('message', (command) => engine.processCommand(command));
`;

export async function createNodeEngine(
	options: {
		readonly hashMb?: number;
		readonly uci?: Readonly<Record<string, string | number | boolean>>;
	} = {}
): Promise<Engine & { readonly info: EngineInfo }> {
	const worker = new Worker(THREAD, { eval: true, workerData: import.meta.url });
	const failed = new Promise<never>((_, reject) => worker.once('error', reject));
	const engine = await Promise.race([
		startEngine(
			{
				send: (command) => worker.postMessage(command),
				listen: (onLine) => worker.on('message', (line: string) => onLine(line)),
				terminate: () => void worker.terminate()
			},
			{ threads: 1, hashMb: options.hashMb ?? 16, uci: options.uci }
		),
		failed
	]);
	return { ...engine, info: { flavor: 'lite-single', threads: 1 } };
}
