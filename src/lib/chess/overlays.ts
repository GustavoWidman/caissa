import { attacks, between } from 'chessops/attacks';
import type { Chess } from 'chessops/chess';
import { makeSquare, opposite, parseSquare } from 'chessops/util';
import { COLORS, type Square } from 'chessops';
import { PIECE_VALUE, attackersOf, see, withTurn } from './material.ts';
import { positionOf, uciOf } from './position.ts';
import type { Color, Fen, SquareName } from './types.ts';

/** The analysis aids drawn on the board. Each one is a pure function of the position. */
export type OverlayKind = 'undefended' | 'pinned' | 'checkable' | 'trapped';

export type Mark =
	/** A piece other than the king that no piece of its own colour defends. */
	| {
			readonly kind: 'undefended';
			readonly square: SquareName;
			readonly color: Color;
			readonly attacked: boolean;
	  }
	/** A piece that cannot move off the line from `by` to `to` without exposing the piece on `to`. */
	| {
			readonly kind: 'pinned';
			readonly square: SquareName;
			readonly color: Color;
			readonly by: SquareName;
			readonly to: SquareName;
			readonly absolute: boolean;
	  }
	/** A king the other side could give check to with one of `checks` if it were their move. */
	| {
			readonly kind: 'checkable';
			readonly square: SquareName;
			readonly color: Color;
			readonly checks: readonly { readonly from: SquareName; readonly to: SquareName }[];
	  }
	/** A piece that is attacked at a loss and has no safe square to go to. */
	| { readonly kind: 'trapped'; readonly square: SquareName; readonly color: Color };

type MarkOf<K extends OverlayKind> = Extract<Mark, { kind: K }>;

const DETECTORS: { readonly [K in OverlayKind]: (pos: Chess, color: Color) => MarkOf<K>[] } = {
	undefended: undefendedPieces,
	pinned: pinnedPieces,
	checkable: checkableKing,
	trapped: trappedPieces
};

/** The marks of the requested kinds for both colours. */
export function findMarks(fen: Fen, kinds: ReadonlySet<OverlayKind>): Mark[] {
	const pos = positionOf(fen);
	return [...kinds].flatMap((kind) =>
		COLORS.flatMap((color): Mark[] => DETECTORS[kind](pos, color))
	);
}

function undefendedPieces(pos: Chess, color: Color): MarkOf<'undefended'>[] {
	const { board } = pos;
	return [...board[color].diff(board.king)]
		.filter((square) => attackersOf(board, square, color).isEmpty())
		.map((square) => ({
			kind: 'undefended',
			square: makeSquare(square),
			color,
			attacked: attackersOf(board, square, opposite(color)).nonEmpty()
		}));
}

export interface Pin {
	readonly pinned: Square;
	readonly by: Square;
	readonly to: Square;
	readonly absolute: boolean;
}

/**
 * Pieces of `color` pinned by an enemy slider: to their king (absolute), or to a more valuable
 * piece by a less valuable slider when stepping off the line loses material (relative).
 */
export function findPins(pos: Chess, color: Color): Pin[] {
	const { board } = pos;
	const pins: Pin[] = [];
	for (const by of board[opposite(color)].intersect(board.sliders())) {
		const slider = board.get(by)!;
		for (const to of board[color]) {
			const pinned = between(by, to).intersect(board.occupied).singleSquare();
			if (pinned === undefined || !board[color].diff(board.king).has(pinned)) continue;
			if (!attacks(slider, by, board.occupied.without(pinned)).has(to)) continue;
			const target = board.getRole(to)!;
			if (target === 'king') {
				pins.push({ pinned, by, to, absolute: true });
				continue;
			}
			const value = PIECE_VALUE[target];
			if (PIECE_VALUE[board.getRole(pinned)!] >= value || PIECE_VALUE[slider.role] >= value)
				continue;
			const stepped = board.clone();
			stepped.take(pinned);
			if (see(stepped, { from: by, to }) > 0) pins.push({ pinned, by, to, absolute: false });
		}
	}
	return pins.filter(
		(pin) => pin.absolute || !pins.some((p) => p.absolute && p.pinned === pin.pinned)
	);
}

function pinnedPieces(pos: Chess, color: Color): MarkOf<'pinned'>[] {
	return findPins(pos, color).map((pin) => ({
		kind: 'pinned',
		square: makeSquare(pin.pinned),
		color,
		by: makeSquare(pin.by),
		to: makeSquare(pin.to),
		absolute: pin.absolute
	}));
}

const PROMOTIONS = ['queen', 'rook', 'bishop', 'knight'] as const;

/** Every legal move of the side to move that gives check, once per origin and destination. */
export function checkingMoves(pos: Chess): { from: Square; to: Square }[] {
	const checks = new Map<string, { from: Square; to: Square }>();
	for (const [from, dests] of pos.allDests()) {
		for (const to of dests) {
			const promotes = pos.board.pawn.has(from) && (to >> 3 === 0 || to >> 3 === 7);
			for (const promotion of promotes ? PROMOTIONS : [undefined]) {
				const move = { from, to, promotion };
				const after = pos.clone();
				after.play(move);
				if (!after.isCheck()) continue;
				const uci = uciOf(pos, move).slice(0, 4);
				checks.set(uci, { from, to: parseSquare(uci.slice(2))! });
			}
		}
	}
	return [...checks.values()];
}

function checkableKing(pos: Chess, color: Color): MarkOf<'checkable'>[] {
	const king = pos.board.kingOf(color);
	const attacker = withTurn(pos, opposite(color));
	if (king === undefined || !attacker) return [];
	const checks = checkingMoves(attacker).map(({ from, to }) => ({
		from: makeSquare(from),
		to: makeSquare(to)
	}));
	return checks.length ? [{ kind: 'checkable', square: makeSquare(king), color, checks }] : [];
}

/**
 * Pieces of `color` other than pawns and the king that the opponent wins by capture, and whose
 * every legal move loses them too. Empty when it cannot legally be `color`'s turn.
 */
export function findTrapped(pos: Chess, color: Color): Square[] {
	const own = withTurn(pos, color);
	if (!own) return [];
	const { board } = own;
	const enemy = opposite(color);
	return [...board[color].diff(board.pawn).diff(board.king)].filter((square) => {
		const value = PIECE_VALUE[board.getRole(square)!];
		const capturable = [...attackersOf(board, square, enemy)].some(
			(from) => see(board, { from, to: square }) > 0
		);
		if (!capturable) return false;
		return [...own.dests(square)].every((to) => {
			const captured = board.getRole(to);
			if (captured && board.getColor(to) === enemy && PIECE_VALUE[captured] >= value) return false;
			return see(board, { from: square, to }) < 0;
		});
	});
}

function trappedPieces(pos: Chess, color: Color): MarkOf<'trapped'>[] {
	return findTrapped(pos, color).map((square) => ({
		kind: 'trapped',
		square: makeSquare(square),
		color
	}));
}
