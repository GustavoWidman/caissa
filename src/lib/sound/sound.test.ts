import { describe, expect, it } from 'vitest';
import type { Fen, Uci } from '#lib/chess/types.ts';
import { soundForMove } from './index.ts';

const at = (fen: string, uci: string) => soundForMove(fen as Fen, uci as Uci);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('soundForMove', () => {
	it('plays a plain move', () => {
		expect(at(START, 'e2e4')).toBe('move');
	});

	it('plays a capture, en passant included', () => {
		expect(at('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'e4d5')).toBe('capture');
		expect(at('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2', 'e5d6')).toBe('capture');
	});

	it('plays castling on either side', () => {
		expect(at('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1g1')).toBe('castle');
		expect(at('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1c1')).toBe('castle');
	});

	it('prefers check over capture and promotion', () => {
		expect(at('4k3/8/8/8/8/8/8/4KR2 w - - 0 1', 'f1f8')).toBe('check');
		expect(at('3rk3/2P5/8/8/8/8/8/4K3 w - - 0 1', 'c7d8q')).toBe('check');
	});

	it('plays promotion', () => {
		expect(at('7k/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7a8n')).toBe('promote');
	});

	it('flags an illegal move', () => {
		expect(at(START, 'e2e5')).toBe('illegal');
	});
});
