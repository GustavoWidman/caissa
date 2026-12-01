import { describe, expect, it } from 'vitest';
import { parseFenText } from './position.ts';
import {
	captureReason,
	checkKindOf,
	decoyOf,
	defenderTacticOf,
	doubleAttackBy,
	intermezzoOf,
	isBackRankMate,
	promotionRunOf,
	trappedBy
} from './tactics.ts';
import type { Uci } from './types.ts';

const fen = (text: string) => parseFenText(text)!;
const uci = (text: string) => text as Uci;
const pv = (text: string) => text.split(' ').map(uci);

describe('why a capture wins', () => {
	it('sees a defender pinned to its king', () => {
		const nimzo = fen('rnbqk2r/1ppp1ppp/4pn2/p2P4/1bP1P3/2N5/PP3PPP/R1BQKBNR b KQkq - 0 5');
		expect(captureReason(nimzo, uci('f6e4'))).toEqual({
			kind: 'pinned-defender',
			defender: { square: 'c3', role: 'knight', color: 'white' },
			pinner: { square: 'b4', role: 'bishop', color: 'black' },
			behind: { square: 'e1', role: 'king', color: 'white' }
		});
	});

	it('sees a defender pinned to its queen', () => {
		const position = fen('r1bq1rk1/ppp2ppp/5n2/6B1/4p3/2N5/PPP2PPP/R2Q1RK1 w - - 0 12');
		expect(captureReason(position, uci('c3e4'))).toMatchObject({
			kind: 'pinned-defender',
			defender: { square: 'f6' },
			behind: { square: 'd8', role: 'queen' }
		});
	});

	it('sees a recapture that allows a back-rank mate', () => {
		const position = fen('3r2k1/5ppp/8/3b4/8/8/3Q1PPP/4R1K1 w - - 0 1');
		expect(captureReason(position, uci('d2d5'))).toMatchObject({
			kind: 'mate-guard',
			defender: { square: 'd8', role: 'rook' },
			mate: 'e1e8',
			backRank: true
		});
	});

	it('counts two attackers against one defender', () => {
		const position = fen('6k1/ppp2ppp/5n2/3p4/8/1BN5/PPP2PPP/6K1 w - - 0 1');
		expect(captureReason(position, uci('c3d5'))).toEqual({
			kind: 'outnumbered',
			attackers: 2,
			defenders: 1
		});
	});

	it('sees a cheaper piece taking a dearer one', () => {
		const position = fen('r2qkbr1/pbp2p1p/n2ppB2/1p6/3P4/1PP1PN1P/P4PP1/RN1QKB1R w KQq - 1 9');
		expect(captureReason(position, uci('f6d8'))).toMatchObject({ kind: 'cheaper' });
	});

	it('sees a piece nothing defends', () => {
		const position = fen('4k3/8/8/4n3/3P4/8/8/4K3 w - - 0 1');
		expect(captureReason(position, uci('d4e5'))).toEqual({ kind: 'undefended' });
	});

	it('gives no reason for an even trade', () => {
		const position = fen('4k3/8/3p4/4n3/8/5N2/8/4K3 w - - 0 1');
		expect(captureReason(position, uci('f3e5'))).toBeUndefined();
	});
});

describe('checks', () => {
	it('sees a discovered check', () => {
		const position = fen('4k3/8/2q5/4N3/8/8/5PPP/4R1K1 w - - 0 1');
		expect(checkKindOf(position, uci('e5c6'))).toMatchObject({
			kind: 'discovered-check',
			by: { square: 'e1', role: 'rook' }
		});
	});

	it('sees a double check', () => {
		const position = fen('4k3/8/8/1q6/4N3/8/5PPP/4R1K1 w - - 0 1');
		expect(checkKindOf(position, uci('e4d6'))?.kind).toBe('double-check');
	});

	it('ignores a plain check', () => {
		const position = fen('4k3/8/8/8/8/8/5PPP/R5K1 w - - 0 1');
		expect(checkKindOf(position, uci('a1a8'))).toBeUndefined();
	});
});

describe('double attacks', () => {
	it('sees a queen threatening mate and a loose knight', () => {
		const position = fen('5rk1/5ppp/8/n7/8/3B4/5PPP/3Q2K1 w - - 0 1');
		expect(doubleAttackBy(position, uci('d1h5'))).toEqual({
			by: { square: 'h5', role: 'queen', color: 'white' },
			target: { square: 'a5', role: 'knight', color: 'black' },
			mate: 'h5h7'
		});
	});

	it('needs the mate threat', () => {
		const position = fen('6k1/5pp1/7p/n7/8/3B4/5PPP/3Q2K1 w - - 0 1');
		expect(doubleAttackBy(position, uci('d1h5'))).toBeUndefined();
	});
});

describe('trapped pieces', () => {
	it('sees a knight on the rim lose its last squares', () => {
		const position = fen('6k1/6pp/5p2/7n/8/4B1P1/5P1P/6K1 w - - 0 1');
		expect(trappedBy(position, uci('g3g4'))).toEqual([
			{ piece: { square: 'h5', role: 'knight', color: 'black' }, pinned: false }
		]);
	});

	it('traps nothing with a check', () => {
		const position = fen('r1bBkb1r/pppn1ppp/8/3n4/3P4/8/PP2PPPP/R2QKBNR b KQkq - 0 7');
		expect(trappedBy(position, uci('f8b4'))).toEqual([]);
	});
});

describe('tactics against a defender', () => {
	it('sees the defender removed', () => {
		const position = fen('5rk1/ppp2ppp/2n5/1B2p3/8/5N1P/PPP2PP1/3R2K1 w - - 0 1');
		expect(defenderTacticOf(position, pv('b5c6 b7c6 f3e5'))).toEqual({
			kind: 'removal',
			defender: { square: 'c6', role: 'knight', color: 'black' },
			target: { square: 'e5', role: 'pawn', color: 'black' }
		});
	});

	it('sees an overloaded defender', () => {
		const position = fen('3q2k1/pppn1ppp/8/2n1b3/8/1N3NP1/P1P2P1P/1Q3BK1 w - - 0 1');
		expect(defenderTacticOf(position, pv('b3c5 d7c5 f3e5'))).toEqual({
			kind: 'overload',
			defender: { square: 'd7', role: 'knight', color: 'black' },
			first: 'c5',
			target: { square: 'e5', role: 'bishop', color: 'black' }
		});
	});

	it('sees a defender chased away', () => {
		const position = fen('6k1/5ppp/2n5/4b3/1P6/2P2N2/5PPP/6K1 w - - 0 1');
		expect(defenderTacticOf(position, pv('b4b5 c6a7 f3e5'))).toMatchObject({
			kind: 'deflection',
			defender: { square: 'c6', role: 'knight' }
		});
		const mirrored = fen('6k1/5ppp/2p2n2/1p6/4B3/2N5/5PPP/6K1 b - - 0 1');
		expect(defenderTacticOf(mirrored, pv('b5b4 c3a2 f6e4'))).toMatchObject({
			kind: 'deflection',
			defender: { square: 'c3', role: 'knight' }
		});
	});

	it('finds nothing when the later capture was there from the start', () => {
		const position = fen('6k1/ppp2ppp/5n2/3p4/8/1BN5/PPP2PPP/6K1 w - - 0 1');
		expect(defenderTacticOf(position, pv('h2h3 h7h6 c3d5'))).toBeUndefined();
	});
});

describe('decoys', () => {
	it('sees the king lured into a knight fork', () => {
		const position = fen('6k1/6pp/1q6/4N3/8/8/6PP/5R1K w - - 0 1');
		expect(decoyOf(position, pv('f1f8 g8f8 e5d7'))).toEqual({
			piece: { square: 'f8', role: 'king', color: 'black' },
			follow: 'e5d7',
			how: 'fork'
		});
	});
});

describe('in-between moves', () => {
	it('sees a check before the recapture', () => {
		const elephant = fen('r1bqkb1r/pppn1ppp/5n2/3p2B1/3P4/2N5/PP2PPPP/R2QKBNR w KQkq - 0 6');
		const line = pv('c3d5 f6d5 g5d8 f8b4 d1d2 b4d2 e1d2 e8d8');
		expect(intermezzoOf(elephant, line, 'black')).toEqual({ ply: 3, square: 'd8', check: true });
	});

	it('ignores a plain recapture', () => {
		const position = fen('6k1/ppp2ppp/5n2/3p4/8/1BN5/PPP2PPP/6K1 w - - 0 1');
		expect(intermezzoOf(position, pv('c3d5 f6d5 b3d5'), 'white')).toBeUndefined();
	});
});

describe('promotion runs', () => {
	it('follows the pawn to its promotion', () => {
		const position = fen('8/8/1P2k3/8/8/8/8/7K w - - 0 1');
		expect(promotionRunOf(position, pv('b6b7 e6d6 b7b8q'))).toEqual({
			from: 'b6',
			promotesOn: 'b8',
			ply: 2
		});
	});
});

describe('back-rank mates', () => {
	it('tells a back-rank mate from another mate', () => {
		const backRank = fen('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
		expect(isBackRankMate(backRank, pv('d1d8'))).toBe(true);
		const scholar = fen('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
		expect(isBackRankMate(scholar, pv('h5f7'))).toBe(false);
	});
});
