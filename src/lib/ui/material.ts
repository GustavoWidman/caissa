import type { ByColor, Fen, Role } from '#lib/chess/types.ts';

type Taken = Exclude<Role, 'king'>;

const START: Readonly<Record<Taken, number>> = { pawn: 8, knight: 2, bishop: 2, rook: 2, queen: 1 };
export const PIECE_VALUE: Readonly<Record<Taken, number>> = {
	pawn: 1,
	knight: 3,
	bishop: 3,
	rook: 5,
	queen: 9
};
const LETTER: Readonly<Record<string, Taken>> = {
	p: 'pawn',
	n: 'knight',
	b: 'bishop',
	r: 'rook',
	q: 'queen'
};
const ORDER: readonly Taken[] = ['pawn', 'knight', 'bishop', 'rook', 'queen'];

export interface Material {
	/** The pieces each side has taken from the other, cheapest first. */
	readonly captured: ByColor<readonly Taken[]>;
	/** White's material minus Black's, in pawns. */
	readonly diff: number;
}

/**
 * What each side has taken, read off the position against a full set. A promoted piece is
 * counted as the pawn it came from, so promotions do not show up as captures.
 */
export function materialOf(fen: Fen): Material {
	const count = { white: zero(), black: zero() };
	for (const ch of fen.split(' ')[0] ?? '') {
		const role = LETTER[ch.toLowerCase()];
		if (role) count[ch === ch.toLowerCase() ? 'black' : 'white'][role]++;
	}
	const lost = (side: Record<Taken, number>): Taken[] => {
		const promoted = ORDER.filter((r) => r !== 'pawn').reduce(
			(n, r) => n + Math.max(0, side[r] - START[r]),
			0
		);
		const missing = (r: Taken) => Math.max(0, START[r] - side[r] - (r === 'pawn' ? promoted : 0));
		return ORDER.flatMap((r) => Array<Taken>(missing(r)).fill(r));
	};
	const points = (side: Record<Taken, number>) =>
		ORDER.reduce((n, r) => n + side[r] * PIECE_VALUE[r], 0);
	return {
		captured: { white: lost(count.black), black: lost(count.white) },
		diff: points(count.white) - points(count.black)
	};
}

function zero(): Record<Taken, number> {
	return { pawn: 0, knight: 0, bishop: 0, rook: 0, queen: 0 };
}
