import { epdOf, legalMoves, play } from './position.ts';
import type { Fen, Uci } from './types.ts';

export interface Opening {
	readonly eco: string;
	readonly name: string;
}

export interface Continuation {
	readonly uci: Uci;
	/** How often players choose this move, relative to the other continuations of its position. */
	readonly weight: number;
}

export interface OpeningBook {
	/** The opening named for exactly this position, if any. */
	opening(fen: Fen): Opening | undefined;
	isBook(fen: Fen): boolean;
	/** Legal moves from this position that stay on a known line. */
	continuations(fen: Fen): Continuation[];
}

/** Per position: the index of its name in `names`, or -1, and its weight. */
type Data = { names: string[][]; positions: Record<string, number[]> };

let book: Promise<OpeningBook> | undefined;

/** Loads the opening table (about 100 KB gzipped) once, on first use. */
export function loadOpeningBook(): Promise<OpeningBook> {
	book ??= import('./openings.json').then((mod) => bookFrom(mod.default));
	return book;
}

function bookFrom(data: Data): OpeningBook {
	const positions = new Map(Object.entries(data.positions));
	return {
		isBook: (fen) => positions.has(epdOf(fen)),
		opening(fen) {
			const [index = -1] = positions.get(epdOf(fen)) ?? [];
			const [eco, name] = data.names[index] ?? [];
			return eco && name ? { eco, name } : undefined;
		},
		continuations(fen) {
			return legalMoves(fen).flatMap((uci) => {
				const weight = positions.get(epdOf(play(fen, uci)))?.[1];
				return weight === undefined ? [] : [{ uci, weight }];
			});
		}
	};
}

/**
 * The opening of a line of positions: the name of the last named position along it, kept
 * after the line leaves the book.
 */
export function openingAlong(book: OpeningBook, fens: readonly Fen[]): Opening | undefined {
	for (let i = fens.length - 1; i >= 0; i--) {
		const opening = book.opening(fens[i]!);
		if (opening) return opening;
	}
	return undefined;
}
