import { describe, expect, it } from 'vitest';
import { makeBoardFen, parseBoardFen } from 'chessops/fen';
import { parseSquare } from 'chessops/util';
import { START_FEN, parseFenText, replay } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import {
	MIN_STEP_MS,
	placementOf,
	replaySchedule,
	replaySpan,
	routeBetween,
	stagedPiece
} from './replay.ts';

const fen = (text: string) => parseFenText(text)!;
const line = (start: Fen, moves: string) => replay(start, moves.split(' ') as Uci[]);

/** What changes on the board from one placement to the next, as pieces left and pieces arrived. */
function changes(before: string, after: string) {
	const a = parseBoardFen(before).unwrap();
	const b = parseBoardFen(after).unwrap();
	const name = (piece: { role: string; color: string }, square: number) => {
		const letter = piece.role === 'knight' ? 'n' : piece.role[0]!;
		return `${piece.color === 'white' ? letter.toUpperCase() : letter}${'abcdefgh'[square & 7]}${(square >> 3) + 1}`;
	};
	const left: string[] = [];
	const arrived: string[] = [];
	for (let square = 0; square < 64; square++) {
		const was = a.get(square);
		const is = b.get(square);
		if (was && (!is || is.role !== was.role || is.color !== was.color))
			left.push(name(was, square));
		if (is && (!was || is.role !== was.role || is.color !== was.color))
			arrived.push(name(is, square));
	}
	return { left: left.sort(), arrived: arrived.sort() };
}

/** The changes along a route, step by step, with a staged piece put on the board first. */
function stepsAlong(positions: readonly Fen[]) {
	return positions.slice(1).map((to, i) => {
		const from = positions[i]!;
		const board = parseBoardFen(placementOf(from)).unwrap();
		const staged = stagedPiece(from, to);
		if (staged) board.set(parseSquare(staged.square), staged.piece);
		return changes(makeBoardFen(board), placementOf(to));
	});
}

describe('routeBetween', () => {
	const game = line(START_FEN, 'e2e4 e7e5 g1f3 b8c6 f1b5');

	it('goes forward along the new line from the position on screen', () => {
		const route = routeBetween(game.slice(0, 2), game)!;
		expect(route.positions).toEqual(game.slice(1));
	});

	it('goes back along the line on screen to the position jumped to', () => {
		const route = routeBetween(game, game.slice(0, 1))!;
		expect(route.positions).toEqual([...game].reverse());
	});

	it('goes back to where two variations part, then down the other one', () => {
		const other = line(START_FEN, 'e2e4 e7e5 b1c3 g8f6');
		const route = routeBetween(game, other)!;
		expect(route.positions).toEqual([game[5], game[4], game[3], game[2], other[3], other[4]]);
	});

	it('stays put when the lines end on the same position', () => {
		expect(routeBetween(game, [...game])!.positions).toEqual([game[5]]);
	});

	it('finds no way between lines that start apart', () => {
		const elsewhere = [fen('4k3/8/8/8/8/8/8/4K3 w - - 0 1')];
		expect(routeBetween(game, elsewhere)).toBeNull();
	});

	it('knows the line to every position it passes, so a jump can turn back from any of them', () => {
		const other = line(START_FEN, 'd2d4 d7d5');
		const route = routeBetween(game, other)!;
		route.positions.forEach((position, i) => expect(route.lineAt(i).at(-1)).toBe(position));
		expect(route.lineAt(0)).toEqual(game);
		expect(route.lineAt(route.positions.length - 1)).toEqual(other);
		expect(routeBetween(route.lineAt(3), other)!.positions).toEqual(route.positions.slice(3));
	});
});

describe('replaying a capture, castling, en passant and a promotion', () => {
	it('slides a capture back and puts the taken piece back on its square', () => {
		const game = line(START_FEN, 'e2e4 d7d5 e4d5');
		const back = routeBetween(game, game.slice(0, 1))!;
		expect(stepsAlong(back.positions)).toEqual([
			{ left: ['Pd5'], arrived: ['Pe4', 'pd5'] },
			{ left: ['pd5'], arrived: ['pd7'] },
			{ left: ['Pe4'], arrived: ['Pe2'] }
		]);
	});

	it('moves the king and the rook of a castle, either way', () => {
		const game = line(START_FEN, 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1');
		const forward = routeBetween(game.slice(0, 6), game)!;
		expect(stepsAlong(forward.positions).at(-1)).toEqual({
			left: ['Ke1', 'Rh1'],
			arrived: ['Kg1', 'Rf1']
		});
		const back = routeBetween(game, game.slice(0, 5))!;
		expect(stepsAlong(back.positions)[0]).toEqual({
			left: ['Kg1', 'Rf1'],
			arrived: ['Ke1', 'Rh1']
		});
	});

	it('takes the pawn passed en passant, and puts it back on the way back', () => {
		const game = line(START_FEN, 'e2e4 a7a6 e4e5 d7d5 e5d6');
		const forward = routeBetween(game.slice(0, 3), game)!;
		expect(stepsAlong(forward.positions).at(-1)).toEqual({
			left: ['Pe5', 'pd5'],
			arrived: ['Pd6']
		});
		const back = routeBetween(game, game.slice(0, 3))!;
		expect(stepsAlong(back.positions)[0]).toEqual({
			left: ['Pd6'],
			arrived: ['Pe5', 'pd5']
		});
	});

	it('slides a promoting pawn as its new piece, and back as a pawn', () => {
		const start = fen('r3k3/1P6/8/8/8/8/6p1/4K2R w K - 0 1');
		const game = line(start, 'b7a8n e8e7 h1h2 g2g1q');
		const forward = routeBetween(game.slice(0, 1), game)!;
		const steps = stepsAlong(forward.positions);
		expect(steps[0]).toEqual({ left: ['Nb7', 'ra8'], arrived: ['Na8'] });
		expect(steps[3]).toEqual({ left: ['qg2'], arrived: ['qg1'] });
		const back = stepsAlong(routeBetween(game, game.slice(0, 1))!.positions);
		expect(back[0]).toEqual({ left: ['pg1'], arrived: ['pg2'] });
		expect(back[3]).toEqual({ left: ['Pa8'], arrived: ['Pb7', 'ra8'] });
	});

	it('stages nothing for a move that promotes nothing', () => {
		const game = line(START_FEN, 'e2e4 d7d5 e4d5 d8d5 b1c3 d5a2 a1a2');
		for (let i = 1; i < game.length; i++) {
			expect(stagedPiece(game[i - 1]!, game[i]!)).toBeNull();
			expect(stagedPiece(game[i]!, game[i - 1]!)).toBeNull();
		}
		const passant = line(START_FEN, 'e2e4 a7a6 e4e5 d7d5 e5d6');
		expect(stagedPiece(passant[3]!, passant[4]!)).toBeNull();
		expect(stagedPiece(passant[4]!, passant[3]!)).toBeNull();
	});
});

describe('replaySchedule', () => {
	const STEP_MS = [120, 220, 380];
	const sum = (steps: { ms: number }[]) => steps.reduce((total, s) => total + s.ms, 0);
	const plies = (steps: { to: number }[]) => steps.map((s, i) => s.to - (i ? steps[i - 1]!.to : 0));

	it('replays nothing for one move, or when moves do not animate', () => {
		expect(replaySchedule(0, 220)).toEqual([]);
		expect(replaySchedule(1, 220)).toEqual([]);
		expect(replaySchedule(10, 0)).toEqual([]);
		expect(replaySchedule(10, MIN_STEP_MS - 1)).toEqual([]);
	});

	it('plays a short jump one move per step, near the pace of a single move', () => {
		for (const stepMs of STEP_MS) {
			const steps = replaySchedule(3, stepMs);
			expect(steps.map((s) => s.to)).toEqual([1, 2, 3]);
			for (const step of steps) {
				expect(step.ms).toBeLessThanOrEqual(stepMs);
				expect(step.ms).toBeGreaterThan(stepMs * 0.5);
			}
		}
		const two = replaySchedule(2, 220);
		expect(sum(two)).toBeGreaterThan(2 * 220 * 0.85);
	});

	it('never takes longer than the span, however long the jump', () => {
		for (const stepMs of STEP_MS)
			for (let n = 2; n <= 400; n++)
				expect(sum(replaySchedule(n, stepMs))).toBeLessThanOrEqual(replaySpan(stepMs) + 1e-6);
		expect(replaySpan(120)).toBe(600);
		expect(replaySpan(220)).toBeCloseTo(792);
		expect(replaySpan(380)).toBe(900);
	});

	it('reaches the span on long jumps rather than rushing them', () => {
		for (const stepMs of STEP_MS)
			expect(sum(replaySchedule(40, stepMs))).toBeGreaterThan(replaySpan(stepMs) * 0.98);
	});

	it('takes longer the more moves it crosses', () => {
		for (const stepMs of STEP_MS)
			for (let n = 3; n <= 60; n++)
				expect(sum(replaySchedule(n, stepMs))).toBeGreaterThanOrEqual(
					sum(replaySchedule(n - 1, stepMs)) - 1e-6
				);
	});

	it('speeds up as it goes: no step is longer than the one before, nor plays fewer moves', () => {
		for (const stepMs of STEP_MS)
			for (let n = 2; n <= 300; n++) {
				const steps = replaySchedule(n, stepMs);
				steps
					.slice(1)
					.forEach((step, i) => expect(step.ms).toBeLessThanOrEqual(steps[i]!.ms + 1e-9));
				const counts = plies(steps);
				counts.slice(1).forEach((count, i) => expect(count).toBeGreaterThanOrEqual(counts[i]!));
				const pace = (k: number) => counts[k]! / steps[k]!.ms;
				if (n >= 5) expect(pace(steps.length - 1)).toBeGreaterThan(pace(0) * 1.5);
			}
	});

	it('ends every replay on its last move, in steps long enough to show a slide', () => {
		for (const stepMs of STEP_MS)
			for (let n = 2; n <= 300; n++) {
				const steps = replaySchedule(n, stepMs);
				expect(steps.at(-1)!.to).toBe(n);
				steps.forEach((step, i) => {
					expect(step.to).toBeGreaterThan(i ? steps[i - 1]!.to : 0);
					expect(step.ms).toBeGreaterThanOrEqual(MIN_STEP_MS);
				});
			}
	});

	it('samples a long jump: the first move alone, then more moves to a step', () => {
		for (const stepMs of STEP_MS) {
			const steps = replaySchedule(120, stepMs);
			expect(steps.length).toBeLessThanOrEqual(replaySpan(stepMs) / MIN_STEP_MS);
			expect(steps[0]!.to).toBe(1);
			expect(plies(steps).at(-1)).toBeGreaterThan(10);
		}
	});
});
