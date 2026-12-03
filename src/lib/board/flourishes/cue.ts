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
	{ readonly kind: 'start'; readonly square: SquareName } | { readonly kind: 'stop' };

/**
 * Follows what the board shows and says when a flourish starts or stops. One starts when a
 * badge that has a flourish first shows on a move, as soon as the pieces have come to rest.
 * Showing the same badge again leaves things be. A different badge or none stops one in flight
 * or about to start; a flip stops one in flight, and one about to start plays the new way up.
 */
export class FlourishCue {
	#badge: string | null = null;
	#orientation: Color;
	/** Whether a flourish waits for the pieces to come to rest. */
	#pending = false;

	constructor(orientation: Color) {
		this.#orientation = orientation;
	}

	/** Whether a flourish waits for the pieces to come to rest before it starts. */
	get waiting(): boolean {
		return this.#pending;
	}

	/**
	 * Takes what the board shows, whether its badge has a flourish that plays, and whether the
	 * pieces have come to rest. Returns a cue, or null when nothing changes.
	 */
	next(showing: Showing, plays: boolean, settled: boolean): Cue | null {
		const { fen, lastMove, moveClass, orientation } = showing;
		const flipped = orientation !== this.#orientation;
		this.#orientation = orientation;
		const badge = lastMove && moveClass ? `${fen} ${lastMove.join('')} ${moveClass}` : null;
		if (badge !== this.#badge) {
			this.#badge = badge;
			this.#pending = lastMove !== null && plays;
			if (!this.#pending || !settled) return { kind: 'stop' };
		} else if (flipped && !this.#pending) {
			return { kind: 'stop' };
		} else if (!this.#pending || !settled) {
			return null;
		}
		this.#pending = false;
		return plays && lastMove ? { kind: 'start', square: lastMove[1] } : null;
	}
}
