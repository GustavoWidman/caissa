import { describe, expect, it } from 'vitest';
import { parseFenText, play } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import { enqueue, premoveDests, takeTurn, virtualPlacement, type Premoves } from './premoves.ts';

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
		expect(q).toEqual(['b7b8q']);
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

	it('stops sliders at the first piece and castles while the rights remain', () => {
		const start = fen('4k3/8/8/p7/8/8/8/R3K3 b Q - 0 1');
		expect(destsOf(start, [], 'a1')).toEqual(new Set(['a2', 'a3', 'a4', 'a5', 'b1', 'c1', 'd1']));
		expect(destsOf(start, [], 'e1')).toEqual(new Set(['c1', 'd1', 'd2', 'e2', 'f1', 'f2']));
		const moved = queue(start, ['a1a2', 'a2a1']);
		expect(destsOf(start, moved, 'e1').has('c1')).toBe(false);
	});

	it('never lands on the player’s own piece', () => {
		expect(destsOf(AFTER_E4, [], 'd1').has('d2')).toBe(false);
		expect(enqueue(AFTER_E4, 'white', [], 'd1d2')).toEqual([]);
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
		const turn = takeTurn(now, q);
		expect(turn).toEqual({ uci: 'd2d4', rest: ['g1f3'] });
		const after = play(now, turn!.uci);
		expect(virtualPlacement(after, 'white', turn!.rest)).toBe(
			'rnbqkbnr/pppp1ppp/8/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R'
		);
	});

	it('plays a pawn capture once a piece arrives on its square', () => {
		const q = queue(AFTER_E4, ['e4d5']);
		expect(takeTurn(play(AFTER_E4, 'd7d5' as Uci), q)).toEqual({ uci: 'e4d5', rest: [] });
	});

	it('drops the whole queue when the first premove is illegal now', () => {
		const q = queue(AFTER_E4, ['e4e5', 'g1f3']);
		expect(takeTurn(play(AFTER_E4, 'e7e5' as Uci), q)).toBeNull();
	});

	it('cuts the rest at the first premove the new position blocks', () => {
		const start = fen('4k3/8/8/8/8/2n5/8/R3K1N1 b - - 0 1');
		const q = queue(start, ['g1f3', 'a1a8', 'f3g5']);
		const now = play(start, 'c3a2' as Uci);
		expect(takeTurn(now, q)).toEqual({ uci: 'g1f3', rest: [] });
	});
});
