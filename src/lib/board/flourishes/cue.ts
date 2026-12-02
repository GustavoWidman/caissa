import type { Color, Fen, SquareName } from '#lib/chess/types.ts';
import type { MoveClass } from '#lib/review/index.ts';

/** What the board shows that its flourishes follow. */
export interface Showing {
	readonly fen: Fen;
	readonly lastMove: readonly [SquareName, SquareName] | null;
	/** The class of the badge on the last move, or null when it has none. */
	readonly moveClass: MoveClass | null;
	readonly orientation: Color;
}

export type Cue =
	| { readonly kind: 'start'; readonly square: SquareName; readonly delayMs: number }
	| { readonly kind: 'stop' };

/**
 * Follows what the board shows and says when a flourish starts or stops. One starts when a
 * badge that has a flourish first shows on a move, after whatever is left of the moved
 * piece's slide. Showing the same badge again leaves things be; a different badge, none, or a
 * flip stops one in flight.
 */
export class FlourishCue {
	#badge: string | null = null;
	#fen: Fen;
	#orientation: Color;
	/** When the position last changed. The position the board first shows never slid. */
	#movedAt = -Infinity;

	constructor(first: Pick<Showing, 'fen' | 'orientation'>) {
		this.#fen = first.fen;
		this.#orientation = first.orientation;
	}

	/**
	 * Takes what the board shows at `now`, whether its badge has a flourish that plays, and how
	 * long a moved piece slides. Returns a cue, or null when nothing changes.
	 */
	next(showing: Showing, plays: boolean, slideMs: number, now: number): Cue | null {
		const { fen, lastMove, moveClass, orientation } = showing;
		if (fen !== this.#fen) this.#movedAt = now;
		this.#fen = fen;
		const flipped = orientation !== this.#orientation;
		this.#orientation = orientation;
		const badge = lastMove && moveClass ? `${fen} ${lastMove.join('')} ${moveClass}` : null;
		if (badge === this.#badge) return flipped ? { kind: 'stop' } : null;
		this.#badge = badge;
		if (!lastMove || !plays) return { kind: 'stop' };
		const delayMs = Math.max(0, this.#movedAt + slideMs - now);
		return { kind: 'start', square: lastMove[1], delayMs };
	}
}
