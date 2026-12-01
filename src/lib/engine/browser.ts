import type { Engine, EngineInfo, EnginePool } from './index.ts';
import { poolOf } from './pool.ts';
import { startEngine } from './uci-engine.ts';

export interface Device {
	readonly cores: number;
	/** `navigator.deviceMemory` in GB; browsers without it report nothing. */
	readonly memoryGb: number | undefined;
	readonly phone: boolean;
}

export interface Settings {
	/** Threads for one interactive engine. */
	readonly threads: number;
	readonly hashMb: number;
	/** Single-threaded engines in a pool for whole-game analysis. */
	readonly poolSize: number;
}

/** Engine settings for a device. The numbers come from timings in docs/calibration.md. */
export function settingsFor({ cores, memoryGb, phone }: Device): Settings {
	const small = phone || (memoryGb !== undefined && memoryGb <= 4) || cores <= 4;
	return {
		threads: small ? 1 : 2,
		hashMb: small ? 16 : 64,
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

/** Starts one Stockfish 19 lite worker: threaded when the page is cross-origin isolated. */
export async function createEngine(
	options: { readonly threads?: number } = {}
): Promise<Engine & { readonly info: EngineInfo }> {
	const settings = settingsFor(device());
	const threaded = globalThis.crossOriginIsolated === true;
	const info: EngineInfo = threaded
		? { flavor: 'lite-threaded', threads: options.threads ?? settings.threads }
		: { flavor: 'lite-single', threads: 1 };
	const worker = new Worker(
		threaded ? '/engine/stockfish-19-lite.js' : '/engine/stockfish-19-lite-single.js'
	);
	const failed = new Promise<never>((_, reject) => {
		worker.onerror = (event) => reject(new Error(`engine failed to load: ${event.message}`));
	});
	const engine = await Promise.race([
		startEngine(
			{
				send: (command) => worker.postMessage(command),
				listen: (onLine) => (worker.onmessage = (event) => onLine(String(event.data))),
				terminate: () => worker.terminate()
			},
			{ threads: info.threads, hashMb: settings.hashMb }
		),
		failed
	]);
	return { ...engine, info };
}

/** Several single-threaded engines; the default size suits the device. */
export async function createPool(size = settingsFor(device()).poolSize): Promise<EnginePool> {
	const engines = await Promise.all(
		Array.from({ length: size }, () => createEngine({ threads: 1 }))
	);
	return poolOf(engines);
}
