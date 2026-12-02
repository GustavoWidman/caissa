import { makeSan } from 'chessops/san';
import { legalMoves, moveOf, positionOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';

export interface TypedMove {
	readonly uci: Uci;
	readonly san: string;
}

/** What a typed move reads as in a position. */
export type Reading =
	/** Exactly one legal move fits, and nothing longer could: it plays now. */
	| ({ readonly kind: 'move' } & TypedMove)
	/** More typing could still pick a move. `enter` is the move the text already names. */
	| { readonly kind: 'open'; readonly enter: TypedMove | null }
	/** Several legal moves fit and no more typing tells them apart. */
	| { readonly kind: 'ambiguous'; readonly options: readonly string[] }
	| { readonly kind: 'illegal' };

/** The first character of a move: a pawn's file, a piece, or castling. */
export const MOVE_START = /^[a-hA-HNRQKOnrqko0]$/;
/** Any later character, check and capture signs included. */
export const MOVE_CHAR = /^[a-hA-H1-8NBRQKOnrqko0xX=+#-]$/;

const SIGNS = /[xX+#=!?-]/g;

/**
 * Upper-case files fold to lower case; B stays a bishop. Signs drop out, so `exd5`, `ed5`
 * and `exd5+` all read the same.
 */
const normalTyped = (text: string) =>
	text
		.replace(SIGNS, '')
		.replaceAll('0', 'O')
		.replace(/[ACDEFGH]/g, (c) => c.toLowerCase());

interface Candidate extends TypedMove {
	readonly spellings: readonly string[];
}

function candidates(fen: Fen): Candidate[] {
	const pos = positionOf(fen);
	return legalMoves(fen).map((uci) => {
		const san = makeSan(pos, moveOf(pos, uci)!);
		const plain = san.replace(SIGNS, '');
		// `Nf3` stays a spelling of `Ngf3`, so typing it reports the ambiguity.
		const loose = plain.replace(/^([NBRQK])[a-h]?[1-8]?(?=[a-h][1-8])/, '$1');
		return { uci, san, spellings: [...new Set([plain, loose, uci])] };
	});
}

/** Whether `typed` begins `spelling`. Loosely, a lower-case letter also stands for a piece. */
function fits(typed: string, spelling: string, loose: boolean): boolean {
	if (typed.length > spelling.length) return false;
	for (let i = 0; i < typed.length; i++) {
		const want = spelling[i]!;
		if (typed[i] !== want && !(loose && typed[i] === want.toLowerCase())) return false;
	}
	return true;
}

/** Reads typed SAN (`e4`, `Nf3`, `exd5`, `O-O`, `e8=Q`) or UCI (`e2e4`) in a position. */
export function readTyped(fen: Fen, text: string): Reading {
	const typed = normalTyped(text);
	if (!typed) return { kind: 'open', enter: null };
	const all = candidates(fen);
	for (const loose of [false, true]) {
		const partial = all.filter((c) => c.spellings.some((s) => fits(typed, s, loose)));
		if (partial.length === 0) continue;
		const complete = partial.filter((c) =>
			c.spellings.some((s) => s.length === typed.length && fits(typed, s, loose))
		);
		if (complete.length > 1) return { kind: 'ambiguous', options: complete.map((c) => c.san) };
		const named = complete[0];
		const move = named && { uci: named.uci, san: named.san };
		if (move && partial.length === 1) return { kind: 'move', ...move };
		return { kind: 'open', enter: move ?? null };
	}
	return { kind: 'illegal' };
}
