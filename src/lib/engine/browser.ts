import type { Engine, EnginePool } from './index.ts';
import { poolOf } from './pool.ts';
import { startEngine } from './uci-engine.ts';

export interface Device {
	readonly cores: number;
	/** `navigator.deviceMemory` in GB; Safari and Firefox do not report it. */
	readonly memoryGb: number | undefined;
	readonly phone: boolean;
}

export interface Settings {
	readonly hashMb: number;
	/** Single-threaded engines in a pool for whole-game analysis. */
	readonly poolSize: number;
}

/**
 * Engine settings for a device, from timings in desktop Chromium. One thread per engine: extra
 * threads widen the search but reach a given depth no sooner, and reviewing a 90-ply game to
 * depth 16 took 9.0 s on one thread against 14.9 to 18.3 s on two. Parallel engines do scale:
 * four review that game in 3.7 s, eight in 2.3 s. Desktops get four, which leaves cores for the
 * page and the bot's engine; phones, with fewer and slower cores and less memory, get two.
 */
export function settingsFor({ cores, memoryGb, phone }: Device): Settings {
	const small = phone || cores <= 4 || (memoryGb !== undefined && memoryGb <= 4);
	return {
		hashMb: small ? 16 : 32,
		poolSize: Math.max(1, Math.min(small ? 2 : 4, cores - 1))
	};
}

function device(): Device {
	const nav = navigator as Navigator & { deviceMemory?: number };
	return {
		cores: nav.hardwareConcurrency || 2,
		memoryGb: nav.deviceMemory,
		phone: /Mobi|Android|iPhone|iPad/.test(nav.userAgent)
	};
}

/**
 * The longest an engine takes to start. A worker whose WebAssembly cannot get its memory neither
 * answers nor fails, so an engine still starting after this has failed to.
 */
export const START_MS = 30_000;

/**
 * The single-threaded build only. The threaded build is 5 to 10% faster per thread in Chromium
 * but stalls at random in WebKit, which every iOS browser uses, and extra threads do not
 * reach a given depth sooner.
 */
async function startWorker(hashMb: number): Promise<Engine> {
	const worker = new Worker('/engine/stockfish-19-lite-single.js');
	let timer: ReturnType<typeof setTimeout> | undefined;
	const failed = new Promise<never>((_, reject) => {
		worker.onerror = (event) => reject(new Error(`engine failed to load: ${event.message}`));
		timer = setTimeout(() => reject(new Error('engine failed to start in time')), START_MS);
	});
	try {
		return await Promise.race([
			startEngine(
				{
					send: (command) => worker.postMessage(command),
					listen: (onLine) => (worker.onmessage = (event) => onLine(String(event.data))),
					terminate: () => worker.terminate()
				},
				{ hashMb }
			),
			failed
		]);
	} catch (error) {
		worker.terminate();
		throw error;
	} finally {
		clearTimeout(timer);
	}
}

/** Starts one Stockfish 19 lite worker. */
export function createEngine(): Promise<Engine> {
	return startWorker(settingsFor(device()).hashMb);
}

/**
 * Several single-threaded engines; the default size suits the device. When one fails to start,
 * the pool does, and the engines that did start end.
 */
export async function createPool(size = settingsFor(device()).poolSize): Promise<EnginePool> {
	const starts = await Promise.allSettled(Array.from({ length: size }, () => startWorker(16)));
	const engines = starts.flatMap((start) => (start.status === 'fulfilled' ? [start.value] : []));
	const failed = starts.find((start) => start.status === 'rejected');
	if (failed) {
		for (const engine of engines) engine.dispose();
		throw failed.reason;
	}
	return poolOf(engines);
}
