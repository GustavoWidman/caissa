import { describe, expect, it } from 'vitest';
import {
	backRankWeak,
	discoveriesBy,
	forkBy,
	hangingPieces,
	lineTacticsBy,
	materialAlongPv,
	mateThreat,
	promotionThreats
} from './motifs.ts';
import { START_FEN, parseFenText } from './position.ts';
import type { Uci } from './types.ts';

const fen = (text: string) => parseFenText(text)!;
const uci = (text: string) => text as Uci;

describe('hanging pieces', () => {
	it('finds a knight the pawn takes for free', () => {
		expect(hangingPieces(fen('4k3/8/8/4n3/3P4/8/8/4K3 w - - 0 1'), 'black')).toEqual([
			{ piece: { square: 'e5', role: 'knight', color: 'black' }, capture: 'd4e5', gain: 3 }
		]);
	});

	it('finds nothing at the start', () => {
		expect(hangingPieces(START_FEN, 'white')).toEqual([]);
		expect(hangingPieces(START_FEN, 'black')).toEqual([]);
	});
});

describe('forks', () => {
	it('sees a knight forking king and rook', () => {
		expect(forkBy(fen('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1'), uci('b5c7'))).toEqual({
			by: { square: 'c7', role: 'knight', color: 'white' },
			targets: [
				{ square: 'a8', role: 'rook', color: 'black' },
				{ square: 'e8', role: 'king', color: 'black' }
			]
		});
	});

	it('ignores a fork the opponent answers by taking the forker', () => {
		expect(forkBy(fen('rb2k3/8/8/1N6/8/8/8/4K3 w - - 0 1'), uci('b5c7'))).toBeUndefined();
	});
});

describe('pins and skewers', () => {
	it('sees a bishop pinning a knight to the king', () => {
		expect(lineTacticsBy(fen('4k3/8/2n5/8/8/8/8/3BK3 w - - 0 1'), uci('d1a4'))).toEqual([
			{
				kind: 'pin',
				by: { square: 'a4', role: 'bishop', color: 'white' },
				front: { square: 'c6', role: 'knight', color: 'black' },
				back: { square: 'e8', role: 'king', color: 'black' }
			}
		]);
	});

	it('sees a rook skewering the king to the queen', () => {
		expect(lineTacticsBy(fen('3q4/8/8/3k4/8/8/8/R3K3 w - - 0 1'), uci('a1d1'))).toEqual([
			{
				kind: 'skewer',
				by: { square: 'd1', role: 'rook', color: 'white' },
				front: { square: 'd5', role: 'king', color: 'black' },
				back: { square: 'd8', role: 'queen', color: 'black' }
			}
		]);
	});
});

describe('discovered attacks', () => {
	it('sees the rook behind the knight hit the queen', () => {
		expect(discoveriesBy(fen('6k1/4q3/8/8/4N3/8/8/4RK2 w - - 0 1'), uci('e4c5'))).toEqual([
			{
				by: { square: 'e1', role: 'rook', color: 'white' },
				target: { square: 'e7', role: 'queen', color: 'black' }
			}
		]);
	});
});

describe('king safety', () => {
	const backRank = fen('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1');
	const luft = fen('6k1/5pp1/7p/8/8/8/8/R5K1 b - - 0 1');

	it('sees the mate threat on the back rank', () => {
		expect(mateThreat(backRank, 'white')).toBe('a1a8');
		expect(mateThreat(luft, 'white')).toBeUndefined();
	});

	it('calls a back rank weak only without a flight square', () => {
		expect(backRankWeak(backRank, 'black')).toBe(true);
		expect(backRankWeak(luft, 'black')).toBe(false);
		expect(backRankWeak(START_FEN, 'white')).toBe(false);
	});

	it('sees a pawn about to promote', () => {
		expect(promotionThreats(fen('4k3/1P6/8/8/8/8/8/4K3 w - - 0 1'), 'white')).toEqual(['b7']);
		expect(promotionThreats(fen('1n2k3/1P6/8/8/8/8/8/4K3 w - - 0 1'), 'white')).toEqual([]);
	});
});

describe('material along a line', () => {
	it('counts what the side to move wins', () => {
		const line = materialAlongPv(fen('4k3/8/8/4n3/3P4/8/8/4K3 w - - 0 1'), [
			uci('d4e5'),
			uci('e8e7')
		]);
		expect(line.gain).toBe(3);
		expect(line.captures).toEqual([
			{ ply: 0, by: 'white', piece: { square: 'e5', role: 'knight', color: 'black' } }
		]);
	});

	it('settles a line that stops before the recapture', () => {
		const start = fen('r1bqkb1r/pppp1ppp/5n2/4n3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 4');
		const pv = ['d4e5', 'f6e4', 'g1f3', 'f8b4', 'c2c3', 'b4c5', 'c1e3', 'c5e3'].map(uci);
		expect(materialAlongPv(start, pv).gain).toBe(2);
	});
});
