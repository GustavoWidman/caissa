import { describe, expect, it } from 'vitest';
import { parseFenText } from '#lib/chess/position.ts';
import { SearchLines, goCommand, parseInfo } from './uci.ts';

const START = parseFenText('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')!;

describe('parseInfo', () => {
	const line =
		'info depth 12 seldepth 18 multipv 2 score cp 35 nodes 9000 nps 1 time 5 pv e2e4 e7e5';

	it('keeps a White-to-move score as it is', () => {
		expect(parseInfo(line, 'white')).toEqual({
			multiPv: 2,
			line: { depth: 12, score: { kind: 'cp', cp: 35 }, pv: ['e2e4', 'e7e5'] }
		});
	});

	it('flips a Black-to-move score to White’s view', () => {
		expect(parseInfo(line, 'black')?.line.score).toEqual({ kind: 'cp', cp: -35 });
	});

	it('names the winner of a mate from the side to move', () => {
		const mates = (n: number, turn: 'white' | 'black') =>
			parseInfo(`info depth 9 score mate ${n} pv d1h5`, turn)?.line.score;
		expect(mates(3, 'white')).toEqual({ kind: 'mate', winner: 'white', moves: 3 });
		expect(mates(-2, 'white')).toEqual({ kind: 'mate', winner: 'black', moves: 2 });
		expect(mates(1, 'black')).toEqual({ kind: 'mate', winner: 'black', moves: 1 });
		expect(mates(-4, 'black')).toEqual({ kind: 'mate', winner: 'white', moves: 4 });
	});

	it('ignores bound scores and lines without a pv', () => {
		expect(parseInfo('info depth 20 score cp 50 lowerbound nodes 1 pv e2e4', 'white')).toBe(
			undefined
		);
		expect(parseInfo('info depth 20 score cp 50 upperbound nodes 1 pv e2e4', 'white')).toBe(
			undefined
		);
		expect(parseInfo('info depth 20 currmove e2e4 currmovenumber 1', 'white')).toBe(undefined);
		expect(parseInfo('info string NNUE evaluation enabled', 'white')).toBe(undefined);
	});
});

describe('SearchLines', () => {
	it('reports a MultiPV batch once its last line arrives', () => {
		const lines = new SearchLines(START, 'white', 2);
		expect(lines.push('info depth 5 multipv 1 score cp 30 pv e2e4')).toBe(undefined);
		const batch = lines.push('info depth 5 multipv 2 score cp 20 pv d2d4');
		expect(batch?.lines.map((l) => l.pv[0])).toEqual(['e2e4', 'd2d4']);
		expect(batch?.score).toEqual({ kind: 'cp', cp: 30 });
		expect(batch?.depth).toBe(5);

		lines.push('info depth 6 multipv 1 score cp 25 pv d2d4');
		expect(lines.result()).toBe(batch);
	});
});

describe('goCommand', () => {
	it('writes each limit and the move restriction', () => {
		expect(goCommand({ kind: 'nodes', nodes: 500 })).toBe('go nodes 500');
		expect(goCommand({ kind: 'depth', depth: 18, nodes: 2_000_000 })).toBe(
			'go depth 18 nodes 2000000'
		);
		expect(goCommand({ kind: 'infinite' })).toBe('go infinite');
		expect(goCommand({ kind: 'depth', depth: 8 }, ['e2e4' as never, 'd2d4' as never])).toBe(
			'go depth 8 searchmoves e2e4 d2d4'
		);
	});
});
