import type { Color, Fen, GameResult, SquareName } from '#lib/chess/types.ts';
import type { IconName } from '#lib/ui/icons.ts';

/** What a king's square says about how the game ended. */
export type ResultMarkKind = 'winner' | 'mate' | 'resign' | 'timeout' | 'left' | 'draw';

export interface ResultMark {
	readonly kind: ResultMarkKind;
	/** The king's square. */
	readonly square: SquareName;
	readonly color: Color;
}

export interface ResultMarkStyle {
	/** Shown beside the mark while it lands, and read by screen readers. */
	readonly label: string;
	/** The symbol on the mark's disc: an icon, or a short text where no icon says it. */
	readonly symbol: { readonly icon: IconName } | { readonly text: string };
	/** One of `win`, `loss` and `draw`, which the board colours. */
	readonly tone: 'win' | 'loss' | 'draw';
}

export const RESULT_MARKS: Readonly<Record<ResultMarkKind, ResultMarkStyle>> = {
	winner: { label: 'Winner', symbol: { icon: 'crown' }, tone: 'win' },
	mate: { label: 'Checkmate', symbol: { icon: 'mate' }, tone: 'loss' },
	resign: { label: 'Resigned', symbol: { icon: 'flag' }, tone: 'loss' },
	timeout: { label: 'Time out', symbol: { icon: 'clock' }, tone: 'loss' },
	left: { label: 'Left', symbol: { icon: 'flag' }, tone: 'loss' },
	draw: { label: 'Draw', symbol: { text: '½' }, tone: 'draw' }
};

/** The loser's mark for each way a game is won. */
const LOSS: Partial<Record<GameResult['termination'], ResultMarkKind>> = {
	checkmate: 'mate',
	resignation: 'resign',
	timeout: 'timeout',
	abandoned: 'left'
};

/** The square of each king in a position, read from its placement. */
function kings(fen: Fen): Partial<Record<Color, SquareName>> {
	const out: Partial<Record<Color, SquareName>> = {};
	fen
		.split(' ')[0]!
		.split('/')
		.forEach((rank, i) => {
			let file = 0;
			for (const c of rank) {
				if (c >= '1' && c <= '8') file += Number(c);
				else {
					if (c === 'K' || c === 'k')
						out[c === 'K' ? 'white' : 'black'] = `${'abcdefgh'[file]}${8 - i}` as SquareName;
					file++;
				}
			}
		});
	return out;
}

/**
 * The marks on the kings' squares for how a game ended in `fen`: a crown for the winner and the
 * way the other side lost, or a draw on both. A game aborted or stopped by an error has none.
 */
export function resultMarks(fen: Fen, result: GameResult): ResultMark[] {
	const squares = kings(fen);
	const mark = (color: Color, kind: ResultMarkKind): ResultMark[] => {
		const square = squares[color];
		return square ? [{ kind, square, color }] : [];
	};
	if (result.winner === null) {
		if (result.termination === 'aborted' || result.termination === 'error') return [];
		return [...mark('white', 'draw'), ...mark('black', 'draw')];
	}
	const loser: Color = result.winner === 'white' ? 'black' : 'white';
	const loss = LOSS[result.termination];
	return [...mark(result.winner, 'winner'), ...(loss ? mark(loser, loss) : [])];
}
