import { describe, expect, it } from 'vitest';
import { START_FEN, replay } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import { cp, fen, judging, line, mate } from './fixtures.ts';
import { expectedPoints, judgeMove } from './index.ts';

describe('expected points', () => {
	it('is even at zero and symmetric', () => {
		expect(expectedPoints(cp(0))).toBe(0.5);
		expect(expectedPoints(cp(300)) + expectedPoints(cp(-300))).toBeCloseTo(1);
		expect(expectedPoints(cp(300))).toBeGreaterThan(0.7);
	});

	it('gives a mate to its winner', () => {
		expect(expectedPoints(mate('white', 3))).toBe(1);
		expect(expectedPoints(mate('black', 1))).toBe(0);
	});
});

/** The White centipawns at which White's expected score is `points`. */
const cpFor = (points: number) => Math.log(points / (1 - points)) / 0.00368208;

describe('classes by expected-points loss', () => {
	const start = expectedPoints(cp(30));
	const classOf = (loss: number) =>
		judgeMove(judging(START_FEN, 'a2a3', [line(cp(30), 'e2e4 e7e5')], cp(cpFor(start - loss))))
			.class;

	it.each([
		[0.001, 'best'],
		[0.019, 'excellent'],
		[0.021, 'good'],
		[0.049, 'good'],
		[0.051, 'inaccuracy'],
		[0.099, 'inaccuracy'],
		[0.101, 'mistake'],
		[0.199, 'mistake'],
		[0.201, 'blunder'],
		[0.45, 'blunder']
	])('a loss of %f is %s', (loss, expected) => {
		expect(classOf(loss)).toBe(expected);
	});

	it('reports the loss and the best line', () => {
		const judged = judgeMove(
			judging(START_FEN, 'a2a3', [line(cp(30), 'e2e4 e7e5')], cp(cpFor(start - 0.07)))
		);
		expect(judged.loss).toBeCloseTo(0.07);
		expect(judged.best?.pv[0]).toBe('e2e4');
	});

	it('calls the engine move best whatever the score after it', () => {
		const judged = judgeMove(
			judging(START_FEN, 'e2e4', [line(cp(30), 'e2e4'), line(cp(25), 'd2d4')], cp(10))
		);
		expect(judged).toMatchObject({ class: 'best', loss: 0 });
	});
});

describe('special classes', () => {
	it('calls the only legal move forced', () => {
		const position = fen('7k/8/8/8/8/8/6q1/7K w - - 0 1');
		expect(judgeMove(judging(position, 'h1g2', [line(cp(0), 'h1g2')], cp(0))).class).toBe('forced');
	});

	it('calls a move into a book position book', () => {
		const args = judging(START_FEN, 'e2e4', [line(cp(30), 'd2d4')], cp(25), true);
		expect(judgeMove(args).class).toBe('book');
	});

	it('calls the only winning move great', () => {
		const position = fen('r3k3/8/8/1N6/8/8/4PPP1/4K3 w - - 0 1');
		const before = [
			line(cp(732), 'b5c7 e8d7 c7a8'),
			line(cp(220), 'f2f3 e8d7 g2g4'),
			line(cp(192), 'g2g4 e8d7 f2f3')
		];
		expect(judgeMove(judging(position, 'b5c7', before, cp(732))).class).toBe('great');
	});

	it('calls the only mate great even when it takes a pawn', () => {
		const position = fen('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
		const before = [line(mate('white', 1), 'h5f7'), line(cp(-167), 'h5h4 c6d4')];
		expect(judgeMove(judging(position, 'h5f7', before, mate('white', 0))).class).toBe('great');
	});

	it('does not call an obvious recapture great', () => {
		const position = fen('4k3/pp6/8/3b4/4P3/8/PP6/4K3 w - - 0 1');
		const before = [line(cp(40), 'e4d5 e8d7'), line(cp(-300), 'e1d2 d5e4')];
		expect(judgeMove(judging(position, 'e4d5', before, cp(40))).class).toBe('best');
	});

	it('calls taking the piece that just moved best, not great', () => {
		const position = fen('4k3/pp6/2p5/3b4/4P3/8/PPPP4/4K3 w - - 0 1');
		const before = [line(cp(150), 'e4d5 c6d5'), line(cp(-300), 'e1d2 d5e4')];
		const args = judging(position, 'e4d5', before, cp(150));
		expect(judgeMove(args).class).toBe('great');
		expect(judgeMove({ ...args, previous: 'e6d5' as Uci }).class).toBe('best');
	});

	it('calls taking a free piece best, not great', () => {
		const position = fen('4k3/pp6/8/3b4/4P3/8/PPPP4/4K3 w - - 0 1');
		const before = [line(cp(300), 'e4d5 e8d7'), line(cp(-200), 'e1d2 d5e4')];
		expect(judgeMove(judging(position, 'e4d5', before, cp(300))).class).toBe('best');
	});

	it('does not count a piece that was already loose as a sacrifice', () => {
		const moves = 'e2e4 e7e5 g1f3 b8c6 f1c4 c6d4 f3e5 d8g5 e5f7'.split(' ') as Uci[];
		const position = replay(START_FEN, moves).at(-1)!;
		const before = [line(cp(-250), 'g5g2 f7h8 g2h1'), line(cp(-180), 'd4c2 e1f1')];
		const judged = judgeMove(judging(position, 'g5g2', before, cp(-250)));
		expect(judged.class).not.toBe('brilliant');
	});

	describe('a knight takes a pawn that a knight guards', () => {
		const before = [
			line(cp(-180), 'f6e4 d1f3 e6d5 c4d5 d8e7 g1e2'),
			line(cp(-78), 'e8g8 g1f3 d7d6 f1d3')
		];
		const after = cp(-184);

		it('is a free pawn when the guard is pinned to its king', () => {
			const moves = 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 d4d5 a7a5 e2e4'.split(' ') as Uci[];
			const position = replay(START_FEN, moves).at(-1)!;
			expect(judgeMove(judging(position, 'f6e4', before, after)).class).toBe('best');
		});

		it('is a sacrifice when the guard is free', () => {
			const position = fen('rnbqk2r/1pppbppp/4pn2/p2P4/2P1P3/2N5/PP3PPP/R1BQKBNR b KQkq - 0 5');
			expect(judgeMove(judging(position, 'f6e4', before, after)).class).toBe('brilliant');
		});
	});

	describe('a queen sacrifice into smothered mate', () => {
		const position = fen('5r1k/6pp/7N/3Q4/8/8/1qr2PPP/6K1 w - - 0 1');
		const after = mate('white', 1);

		it('is brilliant when nothing else wins', () => {
			const before = [
				line(mate('white', 2), 'd5g8 f8g8 h6f7'),
				line(mate('white', 4), 'h6f7 h8g8 f7h6 g8h8 d5g8 f8g8 h6f7'),
				line(cp(-938), 'h2h4 g7h6')
			];
			expect(judgeMove(judging(position, 'd5g8', before, after)).class).toBe('brilliant');
		});

		it('is only best when another move already wins easily', () => {
			const before = [line(mate('white', 2), 'd5g8 f8g8 h6f7'), line(cp(900), 'h6f7 f8f7')];
			expect(judgeMove(judging(position, 'd5g8', before, after)).class).toBe('best');
		});
	});

	describe('after the opponent leaves a knight to be taken', () => {
		const position = fen('r1bqkb1r/pppp1ppp/5n2/4n3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq - 0 4');
		const before = [
			line(cp(652), 'd4e5 f6e4 g1f3 f8b4 c2c3 b4c5 c1e3 c5e3'),
			line(cp(422), 'c1g5 e5c6 e4e5 d8e7'),
			line(cp(303), 'b1c3 e5c6 e4e5 f6g8')
		];

		it('calls a move that lets it escape a miss', () => {
			expect(judgeMove(judging(position, 'f1d3', before, cp(141))).class).toBe('miss');
		});

		it('calls a move that also loses the game a blunder', () => {
			expect(judgeMove(judging(position, 'd1d3', before, cp(-600))).class).toBe('blunder');
		});

		it('calls taking it best', () => {
			expect(judgeMove(judging(position, 'd4e5', before, cp(652))).class).toBe('best');
		});
	});
});
