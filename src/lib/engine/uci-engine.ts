import { legalMoves, positionOf, turnOf } from '#lib/chess/position.ts';
import type { Evaluation, Fen } from '#lib/chess/types.ts';
import type { Engine, SearchOptions, SearchRequest } from './index.ts';
import { SearchLines, goCommand } from './uci.ts';

/** A running Stockfish that takes UCI commands and prints UCI lines. */
export interface Transport {
	send(command: string): void;
	listen(onLine: (line: string) => void): void;
	terminate(): void;
}

/** The result for a position with no legal move: checkmate or stalemate, found without a search. */
export function terminalEvaluation(fen: Fen): Evaluation {
	const pos = positionOf(fen);
	const score = pos.isCheck()
		? ({ kind: 'mate', winner: pos.turn === 'white' ? 'black' : 'white', moves: 0 } as const)
		: ({ kind: 'cp', cp: 0 } as const);
	return { fen, depth: 0, score, lines: [] };
}

/** Speaks UCI to a transport: handshakes, applies the options, and serializes searches. */
export async function startEngine(
	transport: Transport,
	options: {
		readonly threads: number;
		readonly hashMb: number;
		/** Further UCI options, such as `UCI_LimitStrength`. */
		readonly uci?: Readonly<Record<string, string | number | boolean>>;
	}
): Promise<Engine> {
	let onLine: ((line: string) => void) | undefined;
	let failPending: ((error: Error) => void) | undefined;
	let disposed = false;
	transport.listen((line) => onLine?.(line));

	/** Resolves at the first line starting with `prefix`, passing every line to `each`. */
	const until = (prefix: string, each?: (line: string) => void) =>
		new Promise<void>((resolve, reject) => {
			failPending = reject;
			onLine = (line) => {
				each?.(line);
				if (!line.startsWith(prefix)) return;
				onLine = failPending = undefined;
				resolve();
			};
		});

	const ready = async () => {
		const done = until('readyok');
		transport.send('isready');
		await done;
	};

	const handshake = until('uciok');
	transport.send('uci');
	await handshake;
	transport.send(`setoption name Threads value ${options.threads}`);
	transport.send(`setoption name Hash value ${options.hashMb}`);
	for (const [name, value] of Object.entries(options.uci ?? {}))
		transport.send(`setoption name ${name} value ${value}`);
	await ready();

	let tail: Promise<unknown> = Promise.resolve();
	const serially = <T>(task: () => Promise<T>): Promise<T> => {
		const run = tail.then(() => {
			if (disposed) throw new Error('engine disposed');
			return task();
		});
		tail = run.catch(() => undefined);
		return run;
	};

	let multiPv = 1;

	async function run(request: SearchRequest, { signal, onUpdate }: SearchOptions) {
		signal?.throwIfAborted();
		const { fen, limit, searchMoves } = request;
		const wanted = request.multiPv ?? 1;
		if (wanted !== multiPv) transport.send(`setoption name MultiPV value ${wanted}`);
		multiPv = wanted;

		const moves = searchMoves?.length ?? legalMoves(fen).length;
		const lines = new SearchLines(fen, turnOf(fen), Math.min(wanted, moves));
		const done = until('bestmove', (line) => {
			const update = lines.push(line);
			if (update) onUpdate?.(update);
		});
		const stop = () => transport.send('stop');
		signal?.addEventListener('abort', stop, { once: true });
		transport.send(`position fen ${fen}`);
		transport.send(goCommand(limit, searchMoves));
		try {
			await done;
		} finally {
			signal?.removeEventListener('abort', stop);
		}
		const result = lines.result();
		if (!result) throw signal?.reason ?? new Error(`no result for ${fen}`);
		return result;
	}

	return {
		search(request, searchOptions = {}) {
			if (!legalMoves(request.fen).length) return Promise.resolve(terminalEvaluation(request.fen));
			return serially(() => run(request, searchOptions));
		},
		newGame: () =>
			serially(async () => {
				transport.send('ucinewgame');
				await ready();
			}),
		dispose() {
			disposed = true;
			failPending?.(new Error('engine disposed'));
			transport.terminate();
		}
	};
}
