import { describe, expect, it } from 'vitest';
import { parseFenText } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import { featuresOf, naturalReply } from './features.ts';

const features = (fen: string, uci: string) => featuresOf(parseFenText(fen)!, uci as Uci);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('featuresOf', () => {
	it('sees an even trade of knights', () => {
		const f = features('4k3/8/4p3/3n4/8/4N3/8/4K3 w - - 0 1', 'e3d5');
		expect(f).toMatchObject({ capture: true, trade: true, net: 0, sacrifice: false });
	});

	it('sees the bishop sacrifice on h7 as a sacrifice on the king', () => {
		const f = features('r1bq1rk1/pppn1ppp/4p3/3pP3/1b1P4/2NB1N2/PPP2PPP/R2QK2R w KQ - 0 8', 'd3h7');
		expect(f).toMatchObject({ check: true, kingZone: true, net: -2, sacrifice: true });
	});

	it('reads castling as castling, not as taking the rook', () => {
		const f = features(
			'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
			'e1g1'
		);
		expect(f).toMatchObject({ castle: true, capture: false, net: 0 });
	});

	it('sees a bishop move that clears the way to castle', () => {
		const f = features('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f1c4');
		expect(f.readiesCastle).toBe(true);
	});

	it('calls a rook pawn odd and a centre pawn ordinary', () => {
		expect(features(START, 'h2h4').odd).toBe(true);
		expect(features(START, 'e2e4')).toMatchObject({ odd: false, kingZone: false });
	});

	it('counts the king’s gambit pawn as offered', () => {
		const f = features('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'f2f4');
		expect(f).toMatchObject({ pawn: true, net: -1 });
	});

	it('storms pawns at a castled king', () => {
		const f = features(
			'r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP4/PPP2PPP/R1BQK1NR w KQ - 0 6',
			'g2g4'
		);
		expect(f.kingZone).toBe(true);
	});

	it('sees a threat to a loose piece', () => {
		const f = features('4k3/8/8/8/1n6/8/8/2B1K3 w - - 0 1', 'c1d2');
		expect(f.threat).toBe(true);
	});
});

describe('naturalReply', () => {
	it('takes the pawn the gambit offers', () => {
		expect(
			naturalReply(parseFenText('rnbqkbnr/pppp1ppp/8/4p3/4PP2/8/PPPP2PP/RNBQKBNR b KQkq - 0 2')!)
		).toBe('e5f4');
	});

	it('takes a loose rook', () => {
		expect(naturalReply(parseFenText('4k3/8/8/3q4/8/8/3R4/K7 b - - 0 1')!)).toBe('d5d2');
	});

	it('leaves a defended rook alone when taking it loses the queen', () => {
		expect(naturalReply(parseFenText('4k3/8/8/3q4/8/8/3R4/4K3 b - - 0 1')!)).toBeUndefined();
	});
});
