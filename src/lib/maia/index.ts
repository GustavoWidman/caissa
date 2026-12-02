import type { Fen, Uci } from '#lib/chess/types.ts';
import { encodeHistory, movePolicy } from './encode.ts';

/**
 * Maia 3, a network trained on Lichess games to predict the move a player of a given rating
 * makes. It ranks moves by how likely a person is to play them, not by how good they are.
 */
export interface Maia {
	/** What a player rated `elo`, facing one rated `opponentElo`, plays in the latest of `fens`. */
	predict(fens: readonly Fen[], elo: number, opponentElo: number): Promise<Prediction>;
	dispose(): void;
}

export interface Prediction {
	/** Every legal move with its probability, most likely first. */
	readonly moves: readonly (readonly [Uci, number])[];
}

/** The ratings Maia 3 learned from: Lichess blitz, 600 to 2600. */
export const MAIA_RANGE = [600, 2600] as const;

/** The model file under the site root. */
export const MAIA_MODEL = 'maia/maia3-5m.onnx';
/** The directory under the site root that holds onnxruntime's WebAssembly files. */
export const MAIA_RUNTIME = 'maia/';

/** Runs the network on one encoded input and returns its move logits. */
export type Infer = (
	history: Float32Array,
	elo: number,
	opponentElo: number
) => Promise<{ readonly move: Float32Array }>;

/** A Maia over any way of running the network. Calls run one at a time, in call order. */
export function maiaOver(infer: Infer, dispose: () => void): Maia {
	let queue: Promise<unknown> = Promise.resolve();
	return {
		predict(fens, elo, opponentElo) {
			const fen = fens.at(-1)!;
			const run = queue.then(async () => {
				const { move } = await infer(encodeHistory(fens), elo, opponentElo);
				return { moves: movePolicy(fen, move) };
			});
			queue = run.catch(() => undefined);
			return run;
		},
		dispose
	};
}
