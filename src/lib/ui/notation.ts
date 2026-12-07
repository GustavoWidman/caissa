import type { Color } from '#lib/chess/types.ts';
import type { FigurinePiece } from './figurines.ts';

/** A run of plain text, or a piece's letter in a move, drawn as its figurine. */
export type NotationSegment =
	| { readonly kind: 'text'; readonly text: string }
	| { readonly kind: 'piece'; readonly piece: FigurinePiece; readonly color: Color };

/**
 * A move in SAN, after its number when it has one: `Nf3`, `12.Nbd7`, `12... Qxh7+`, `e8=Q`,
 * `O-O`. The groups are the number, the moving piece, the squares, the promoted piece, and the
 * rest of the move.
 */
const MOVE =
	/(?<!\w)(\d+(?:\.\.\.|…|\.) ?)?(?:([KQRBN])?([a-h]?[1-8]?x?[a-h][1-8])(?:=([QRBN]))?|(O-O(?:-O)?))([+#]?)(?![\w=])/g;

/**
 * Splits text into plain runs and figurines, one for each piece letter in a move it names. A
 * move's colour comes from its number, `12.` for White and `12...` for Black, and alternates
 * along a run of moves set apart only by spaces. A run with no number starts with `color`,
 * when given; without either, every move counts as White's, drawn in outline.
 */
export function notation(text: string, color?: Color): NotationSegment[] {
	const out: NotationSegment[] = [];
	const say = (text: string | undefined) => {
		if (!text) return;
		const last = out.at(-1);
		if (last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text + text };
		else out.push({ kind: 'text', text });
	};
	let at = 0;
	// The colour of the next move in the run, while it is known.
	let next: Color | undefined;
	for (const match of text.matchAll(MOVE)) {
		const [whole, number, piece, squares, promoted, castle, check] = match;
		const gap = text.slice(at, match.index);
		if (at === 0 || gap.trim() !== '') next = color;
		if (number) next = /(\.\.\.|…) ?$/.test(number) ? 'black' : 'white';
		const mover = next ?? 'white';
		say(gap);
		say(number);
		if (piece) out.push({ kind: 'piece', piece: piece as FigurinePiece, color: mover });
		say(squares ?? castle);
		if (promoted) {
			say('=');
			out.push({ kind: 'piece', piece: promoted as FigurinePiece, color: mover });
		}
		say(check);
		if (next) next = next === 'white' ? 'black' : 'white';
		at = match.index + whole.length;
	}
	say(text.slice(at));
	return out;
}
