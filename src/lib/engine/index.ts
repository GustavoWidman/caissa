import type { Evaluation, Fen, Uci } from '#lib/chess/types.ts';

export type SearchLimit =
	| { readonly kind: 'depth'; readonly depth: number }
	| { readonly kind: 'nodes'; readonly nodes: number }
	| { readonly kind: 'movetime'; readonly ms: number }
	| { readonly kind: 'infinite' };

export interface SearchRequest {
	readonly fen: Fen;
	readonly limit: SearchLimit;
	/** Number of best lines to return. Defaults to 1. */
	readonly multiPv?: number;
	/** Restricts the search to these moves. */
	readonly searchMoves?: readonly Uci[];
}

export interface SearchOptions {
	/** Aborting stops the search; the promise resolves with the deepest result so far. */
	readonly signal?: AbortSignal;
	/** Called with each improved result while the search runs. */
	readonly onUpdate?: (evaluation: Evaluation) => void;
}

export interface Engine {
	/** Searches one position. Calls run one at a time, in call order. */
	search(request: SearchRequest, options?: SearchOptions): Promise<Evaluation>;
	/** Clears the hash table between unrelated games. */
	newGame(): Promise<void>;
	dispose(): void;
}

export interface EngineInfo {
	readonly flavor: 'lite-threaded' | 'lite-single';
	readonly threads: number;
}

/** Starts one Stockfish 19 lite worker. Implementation: src/lib/engine. */
export declare function createEngine(options?: {
	readonly threads?: number;
}): Promise<Engine & { readonly info: EngineInfo }>;

/** Several engines that share a queue, for analysing a whole game at once. */
export interface EnginePool extends Pick<Engine, 'search' | 'dispose'> {
	readonly size: number;
}

export declare function createPool(size?: number): Promise<EnginePool>;

/**
 * Cached analysis of the positions a screen shows. A newer request for another position
 * cancels the older one; repeated requests for the same position and depth hit the cache.
 */
export interface Analyser {
	evaluate(
		fen: Fen,
		options: { readonly depth: number; readonly multiPv?: number; readonly signal?: AbortSignal }
	): Promise<Evaluation>;
	/** The deepest cached evaluation of a position, if any. */
	cached(fen: Fen): Evaluation | undefined;
	dispose(): void;
}

export declare function createAnalyser(engine: Engine): Analyser;
