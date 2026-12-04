import { describe, expect, it } from 'vitest';
import { parseFenText, play } from '#lib/chess/position.ts';
import type { Fen, SquareName, Uci } from '#lib/chess/types.ts';
import {
	enqueue,
	premoveDests,
	premovePress,
	takeTurn,
	virtualPlacement,
	type Premoves
} from './premoves.ts';

const fen = (text: string) => parseFenText(text)!;

/** After 1.e4: Black to move, White premoves. */
const AFTER_E4 = fen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');

function queue(start: Fen, moves: readonly string[]): Premoves {
	let q: Premoves = [];
	for (const uci of moves) {
		const next = enqueue(start, 'white', q, uci);
		expect(next, `${uci} should queue`).not.toBe(q);
		q = next;
	}
	return q;
}

const ucis = (q: Premoves) => q.map((premove) => premove.uci);

/** A turn's move and the moves left queued. */
function turn(now: Fen, q: Premoves) {
	const out = takeTurn(now, q);
	return out && { uci: out.uci, rest: ucis(out.rest) };
}

const destsOf = (start: Fen, q: Premoves, square: string) =>
	new Set(premoveDests(start, 'white', q).get(square as never));

describe('virtualPlacement', () => {
	it('plays a stacked queue out, each premove from where the last left the pieces', () => {
		const q = queue(AFTER_E4, ['g1f3', 'f1c4', 'e1g1']);
		expect(virtualPlacement(AFTER_E4, 'white', q)).toBe(
			'rnbqkbnr/pppppppp/8/8/2B1P3/5N2/PPPP1PPP/RNBQ1RK1'
		);
	});

	it('removes a piece a premove captures', () => {
		const start = fen('rnbqkbnr/ppp1pppp/8/3p4/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 2');
		const q = queue(start, ['e4d5']);
		expect(virtualPlacement(start, 'white', q)).toBe(
			'rnbqkbnr/ppp1pppp/8/3P4/8/2N5/PPPP1PPP/R1BQKBNR'
		);
	});

	it('promotes a pawn premoved to the last rank to a queen', () => {
		const start = fen('4k3/1P6/8/8/8/8/8/4K3 b - - 0 1');
		const q = queue(start, ['b7b8']);
		expect(ucis(q)).toEqual(['b7b8q']);
		expect(virtualPlacement(start, 'white', q)).toBe('1Q2k3/8/8/8/8/8/8/4K3');
	});
});

describe('premoveDests', () => {
	it('lets a pawn take on an empty square and push ahead', () => {
		expect(destsOf(AFTER_E4, [], 'e4')).toEqual(new Set(['d5', 'e5', 'f5']));
		expect(destsOf(AFTER_E4, [], 'd2')).toEqual(new Set(['c3', 'd3', 'd4', 'e3']));
		expect(virtualPlacement(AFTER_E4, 'white', queue(AFTER_E4, ['e4d5']))).toBe(
			'rnbqkbnr/pppppppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR'
		);
	});

	it('runs sliders through the opponent’s pieces and castles while the rights remain', () => {
		const start = fen('4k3/8/8/p7/8/8/8/R3K3 b Q - 0 1');
		expect(destsOf(start, [], 'a1')).toEqual(
			new Set(['a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'b1', 'c1', 'd1'])
		);
		expect(destsOf(start, [], 'e1')).toEqual(new Set(['c1', 'd1', 'd2', 'e2', 'f1', 'f2']));
		const moved = queue(start, ['a1a2', 'a2a1']);
		expect(destsOf(start, moved, 'e1').has('c1')).toBe(false);
	});

	it('lands on the player’s own piece, to recapture there, but never on the king', () => {
		const d1 = destsOf(AFTER_E4, [], 'd1');
		expect(d1.has('d2')).toBe(true);
		expect(d1.has('d3')).toBe(false);
		expect(d1.has('e1')).toBe(false);
		expect(destsOf(AFTER_E4, [], 'e2')).toEqual(new Set());
		expect(destsOf(AFTER_E4, [], 'e1')).toEqual(new Set(['d1', 'd2', 'e2', 'f1', 'f2']));
		expect(ucis(enqueue(AFTER_E4, 'white', [], 'd1d2'))).toEqual(['d1d2']);
	});
});

describe('enqueue', () => {
	it('takes as many premoves as you queue', () => {
		const shuffle = Array.from({ length: 40 }, (_, i) => (i % 2 ? 'f3g1' : 'g1f3'));
		const long = queue(AFTER_E4, shuffle);
		expect(long).toHaveLength(40);
		expect(enqueue(AFTER_E4, 'white', long, 'g1f3')).toHaveLength(41);
	});
});

describe('takeTurn', () => {
	it('plays the first premove and keeps the rest for the next turn', () => {
		const q = queue(AFTER_E4, ['d2d4', 'g1f3']);
		const now = play(AFTER_E4, 'e7e5' as Uci);
		const next = takeTurn(now, q);
		expect(next && { uci: next.uci, rest: ucis(next.rest) }).toEqual({
			uci: 'd2d4',
			rest: ['g1f3']
		});
		const after = play(now, next!.uci);
		expect(virtualPlacement(after, 'white', next!.rest)).toBe(
			'rnbqkbnr/pppp1ppp/8/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R'
		);
	});

	it('plays a pawn capture once a piece arrives on its square', () => {
		const q = queue(AFTER_E4, ['e4d5']);
		expect(turn(play(AFTER_E4, 'd7d5' as Uci), q)).toEqual({ uci: 'e4d5', rest: [] });
	});

	it('drops the whole queue when the first premove is illegal now', () => {
		const q = queue(AFTER_E4, ['e4e5', 'g1f3']);
		expect(turn(play(AFTER_E4, 'e7e5' as Uci), q)).toBeNull();
	});

	it('cuts the rest at the first premove the new position rules out', () => {
		const start = fen('4k3/8/8/8/8/1n6/8/R3K1N1 b - - 0 1');
		const q = queue(start, ['g1f3', 'a1a8', 'f3g5']);
		const now = play(start, 'b3a1' as Uci);
		expect(turn(now, q)).toEqual({ uci: 'g1f3', rest: [] });
	});

	it('recaptures with a pawn on a piece the opponent takes', () => {
		const start = fen('4k3/8/4p3/3N4/2P5/8/8/4K3 b - - 0 1');
		const q = queue(start, ['c4d5']);
		expect(virtualPlacement(start, 'white', q)).toBe('4k3/8/4p3/3P4/8/8/8/4K3');
		expect(turn(play(start, 'e6d5' as Uci), q)).toEqual({ uci: 'c4d5', rest: [] });
	});

	it('recaptures along a line the taking piece clears', () => {
		const start = fen('4k3/8/8/4N3/8/2q5/8/B6K b - - 0 1');
		const q = queue(start, ['a1e5']);
		expect(turn(play(start, 'c3e5' as Uci), q)).toEqual({ uci: 'a1e5', rest: [] });
	});

	it('drops a capture whose piece has moved off its square', () => {
		const start = fen('4k3/8/8/1p1R4/8/8/8/4K3 b - - 0 1');
		const q = queue(start, ['d5b5']);
		expect(q).toEqual([{ uci: 'd5b5', captures: true }]);
		expect(turn(play(start, 'b5b4' as Uci), q)).toBeNull();
		expect(turn(play(start, 'e8f7' as Uci), q)).toEqual({ uci: 'd5b5', rest: [] });
	});

	it('plays a quiet premove as a capture when a piece arrives on its square', () => {
		const start = fen('4k3/1p6/8/3R4/8/8/8/4K3 b - - 0 1');
		const q = queue(start, ['d5b5']);
		expect(q).toEqual([{ uci: 'd5b5', captures: false }]);
		expect(turn(play(start, 'b7b5' as Uci), q)).toEqual({ uci: 'd5b5', rest: [] });
	});

	it('keeps a later capture to its square over the turns before it', () => {
		const start = fen('4k3/8/8/1p6/8/8/8/R3K3 b - - 0 1');
		const q = queue(start, ['a1a5', 'a5b5']);
		const first = takeTurn(play(start, 'e8d8' as Uci), q)!;
		expect(first.rest).toEqual([{ uci: 'a5b5', captures: true }]);
		const now = play(play(start, 'e8d8' as Uci), first.uci);
		expect(turn(play(now, 'b5b4' as Uci), first.rest)).toBeNull();
	});

	it('drops a recapture when the opponent leaves the piece alone', () => {
		const start = fen('4k3/8/4p3/3N4/2P5/8/8/4K3 b - - 0 1');
		const q = queue(start, ['c4d5']);
		expect(turn(play(start, 'e8d7' as Uci), q)).toBeNull();
	});
});

describe('premovePress', () => {
	const press = (q: Premoves, selected: string | null, square: string) =>
		premovePress(AFTER_E4, 'white', q, selected as SquareName | null, square as SquareName);

	it('picks up the player’s piece, where the queued premoves leave it', () => {
		expect(press([], null, 'g1')).toEqual({ kind: 'select', square: 'g1' });
		const q = queue(AFTER_E4, ['g1f3']);
		expect(press(q, null, 'f3')).toEqual({ kind: 'select', square: 'f3' });
		expect(press(q, 'b1', 'f3')).toEqual({ kind: 'select', square: 'f3' });
	});

	it('premoves the selected piece to a square it can premove to', () => {
		const q = queue(AFTER_E4, ['g1f3']);
		expect(press(q, 'f3', 'g5')).toEqual({ kind: 'premove', uci: 'f3g5' });
		expect(press(queue(AFTER_E4, ['g1f3', 'f3g5']), 'g5', 'h3')).toEqual({
			kind: 'premove',
			uci: 'g5h3'
		});
	});

	it('premoves onto a square another premove uses, emptied or held', () => {
		const q = queue(AFTER_E4, ['d2d4']);
		expect(press(q, 'd1', 'd2')).toEqual({ kind: 'premove', uci: 'd1d2' });
		expect(press(queue(AFTER_E4, ['g1f3']), 'h1', 'g1')).toEqual({ kind: 'premove', uci: 'h1g1' });
		// The pawn recaptures on the knight's square rather than the knight being picked up.
		expect(press(queue(AFTER_E4, ['g1f3']), 'g2', 'f3')).toEqual({
			kind: 'premove',
			uci: 'g2f3'
		});
	});

	it('only deselects on an empty square or the opponent’s piece out of reach', () => {
		const q = queue(AFTER_E4, ['g1f3']);
		expect(press(q, null, 'h5')).toEqual({ kind: 'deselect' });
		expect(press(q, null, 'e7')).toEqual({ kind: 'deselect' });
		expect(press(q, 'f3', 'a8')).toEqual({ kind: 'deselect' });
	});

	it('takes a selection that no longer holds the player’s piece as none', () => {
		const q = queue(AFTER_E4, ['g1f3']);
		expect(press(q, 'g1', 'h3')).toEqual({ kind: 'deselect' });
		expect(press(q, 'e7', 'e5')).toEqual({ kind: 'deselect' });
	});

	it('promotes a pawn pressed onto the last rank to a queen', () => {
		const start = fen('4k3/1P6/8/8/8/8/8/4K3 b - - 0 1');
		expect(premovePress(start, 'white', [], 'b7', 'b8')).toEqual({ kind: 'premove', uci: 'b7b8q' });
	});
});
