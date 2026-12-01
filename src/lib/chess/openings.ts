import { epdOf, legalMoves, play } from './position.ts';
import type { Fen, Uci } from './types.ts';

export interface Opening {
	readonly eco: string;
	readonly name: string;
}

export interface OpeningBook {
	/** The opening this position belongs to, when it lies on a known line. */
	opening(fen: Fen): Opening | undefined;
	isBook(fen: Fen): boolean;
	/** Legal moves from this position that stay on a known line. */
	continuations(fen: Fen): Uci[];
}

type Data = { names: string[][]; positions: Record<string, number> };

let book: Promise<OpeningBook> | undefined;

/** Loads the opening table (about 100 KB gzipped) once, on first use. */
export function loadOpeningBook(): Promise<OpeningBook> {
	book ??= import('./openings.json').then((mod) => bookFrom(mod.default));
	return book;
}

function bookFrom(data: Data): OpeningBook {
	const positions = new Map(Object.entries(data.positions));
	const isBook = (fen: Fen) => positions.has(epdOf(fen));
	return {
		isBook,
		opening(fen) {
			const index = positions.get(epdOf(fen));
			const [eco, name] = index === undefined ? [] : (data.names[index] ?? []);
			return eco && name ? { eco, name } : undefined;
		},
		continuations(fen) {
			return legalMoves(fen).filter((uci) => isBook(play(fen, uci)));
		}
	};
}
