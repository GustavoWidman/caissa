import { describe, expect, it } from 'vitest';
import type { Fen, Termination } from '#lib/chess/types.ts';
import { resultMarks } from './result.ts';

describe('resultMarks', () => {
	// Fool's mate: white is mated with the king on e1, black's king still on e8.
	const mated = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3' as Fen;

	it('crowns the winner and marks how the other side lost', () => {
		expect(resultMarks(mated, { winner: 'black', termination: 'checkmate' })).toEqual([
			{ kind: 'winner', square: 'e8', color: 'black' },
			{ kind: 'mate', square: 'e1', color: 'white' }
		]);
		const kinds = (termination: Termination) =>
			resultMarks(mated, { winner: 'white', termination }).map((m) => m.kind);
		expect(kinds('resignation')).toEqual(['winner', 'resign']);
		expect(kinds('timeout')).toEqual(['winner', 'timeout']);
		expect(kinds('abandoned')).toEqual(['winner', 'left']);
	});

	it('marks a draw on both kings, and nothing for a game that never counted', () => {
		expect(resultMarks(mated, { winner: null, termination: 'stalemate' })).toEqual([
			{ kind: 'draw', square: 'e1', color: 'white' },
			{ kind: 'draw', square: 'e8', color: 'black' }
		]);
		expect(resultMarks(mated, { winner: null, termination: 'aborted' })).toEqual([]);
		expect(resultMarks(mated, { winner: null, termination: 'error' })).toEqual([]);
	});

	it('finds a king anywhere on the board', () => {
		const corner = '7k/8/8/8/8/8/8/K7 w - - 0 1' as Fen;
		expect(
			resultMarks(corner, { winner: 'black', termination: 'resignation' }).map((m) => m.square)
		).toEqual(['h8', 'a1']);
	});
});
