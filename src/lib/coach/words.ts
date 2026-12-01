import type { PieceAt } from '#lib/chess/motifs.ts';
import { isUci, legalMoves, play, sanOf } from '#lib/chess/position.ts';
import type { Color, Fen, Role, SquareName, Uci } from '#lib/chess/types.ts';
import type { CoachBrush, CoachShape } from './index.ts';

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "your knight on f3" for the student's pieces, "the black knight on f3" for the other side's. */
export function pieceName(piece: PieceAt, student: Color): string {
	return `${owner(piece.color, student)} ${piece.role} on ${piece.square}`;
}

/** "your knight on f3" or "the knight on f3": the square already tells the pieces apart. */
export function pieceRef(piece: PieceAt, student: Color): string {
	return `${piece.color === student ? 'your' : 'the'} ${piece.role} on ${piece.square}`;
}

/** "your" or "the black", before a piece name. */
export function owner(color: Color, student: Color): string {
	return color === student ? 'your' : `the ${color}`;
}

/** "your king and rook", naming the owner once. */
export function piecesName(pieces: readonly PieceAt[], student: Color): string {
	const roles: Role[] = pieces.map((piece) => piece.role);
	const list =
		roles.length > 1 ? `${roles.slice(0, -1).join(', ')} and ${roles.at(-1)}` : `${roles[0]}`;
	return `${owner(pieces[0]!.color, student)} ${list}`;
}

/** "You" for the student, "White" or "Black" for the other side. */
export function sideName(color: Color, student: Color): string {
	return color === student ? 'You' : capitalize(color);
}

/** A line of moves in SAN, played from `fen`, stopping at the first illegal one. */
export function sanLine(fen: Fen, pv: readonly Uci[], plies: number): string {
	const out: string[] = [];
	let position = fen;
	for (const uci of pv.slice(0, plies)) {
		if (!isUci(uci) || !legalMoves(position).includes(uci)) break;
		out.push(sanOf(position, uci));
		position = play(position, uci);
	}
	return out.join(' ');
}

/** "5...Nxe4 6.Bd3 d5": a line in SAN with move numbers, stopping at the first illegal move. */
export function numberedLine(fen: Fen, pv: readonly Uci[], plies: number): string {
	const [, turn, , , , fullmove] = fen.split(' ');
	let number = Number(fullmove);
	let white = turn === 'w';
	return sanLine(fen, pv, plies)
		.split(' ')
		.filter(Boolean)
		.map((san, i) => {
			const text = white ? `${number}.${san}` : i === 0 ? `${number}...${san}` : san;
			if (!white) number++;
			white = !white;
			return text;
		})
		.join(' ');
}

export const squaresOf = (uci: Uci) =>
	[uci.slice(0, 2) as SquareName, uci.slice(2, 4) as SquareName] as const;

export function arrow(uci: Uci, brush: CoachBrush): CoachShape {
	const [from, to] = squaresOf(uci);
	return { kind: 'arrow', from, to, brush };
}

/** How a position looks from one side, as the end of "X keeps ...", or nothing when worse. */
export function outlook(points: number): string | undefined {
	if (points >= 0.9) return 'a winning position';
	if (points >= 0.7) return 'a clear advantage';
	if (points >= 0.55) return 'a small edge';
	if (points >= 0.45) return 'the balance';
	return undefined;
}
