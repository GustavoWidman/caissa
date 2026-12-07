import type { AnimCurrent } from '@lichess-org/chessground/anim';
import type { State } from '@lichess-org/chessground/state';
import type { PieceNode } from '@lichess-org/chessground/types';

/** chessground's own curve for a slide, cubic in and out, as one the compositor runs. */
const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';

const handled = new WeakSet<State['dom']>();

/**
 * Runs chessground's piece slides on the compositor, at the display's own rate.
 *
 * chessground slides a piece by writing its `transform` from `requestAnimationFrame`, so a
 * slide moves only as often as the page renders: 60 times a second on an iPhone whose display
 * runs at 120, and 30 in Low Power Mode. Here chessground still plans every slide and keeps its
 * bookkeeping (which pieces slide, which fade, when a drag or a new position cuts one short),
 * but each piece is drawn on its new square at once and slides there as a Web Animation of its
 * `translate`, which composes with chessground's `transform` and which the browser runs off the
 * main thread. chessground's frame-by-frame redraws during a slide are skipped.
 *
 * chessground replaces `state.dom` when it rebuilds the board, so this runs again on its
 * `insert` event. It does nothing for a `state.dom` it has already taken over.
 */
export function slideOnCompositor(state: State): void {
	const dom = state.dom;
	if (handled.has(dom)) return;
	handled.add(dom);
	const draw = dom.redrawNow;
	/** The slide whose pieces are moving, as chessground planned it. */
	let sliding: AnimCurrent | undefined;
	let slides: Animation[] = [];
	const stop = () => {
		for (const slide of slides) slide.cancel();
		slides = [];
	};

	const redrawNow = (skipSvg?: boolean) => {
		const current = state.animation.current;
		if (!current) {
			// Cut short before its end, by a drag or a position set at once: the pieces jump, as
			// chessground's own slides do.
			if (sliding && performance.now() < sliding.start + 1 / sliding.frequency) stop();
			sliding = undefined;
			return draw(skipSvg);
		}
		// chessground's step through a slide that is already moving: nothing to draw.
		if (current === sliding && skipSvg) return;
		// Every piece where it lands; the slides make up the difference.
		for (const vector of current.plan.anims.values()) vector[2] = vector[3] = 0;
		draw(skipSvg);
		if (current === sliding) return;
		stop();
		sliding = current;
		const duration = current.start + 1 / current.frequency - performance.now();
		if (duration <= 0) return;
		const white = state.orientation === 'white';
		for (let el = dom.elements.board.firstChild; el; el = el.nextSibling) {
			const piece = el as PieceNode;
			if (piece.tagName !== 'PIECE' || !piece.cgAnimating) continue;
			const vector = current.plan.anims.get(piece.cgKey);
			if (!vector) continue;
			// In squares, which are the piece's own size.
			const x = (white ? vector[0] : -vector[0]) * 100;
			const y = (white ? -vector[1] : vector[1]) * 100;
			slides.push(piece.animate({ translate: [`${x}% ${y}%`, '0 0'] }, { duration, easing: EASE }));
		}
	};

	dom.redrawNow = redrawNow;
	let queued = false;
	dom.redraw = () => {
		if (queued) return;
		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			redrawNow();
		});
	};
}
