import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { START_FEN, replay } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import { MOVES, encodeHistory, moveIndex } from './encode.ts';
import type { Maia } from './index.ts';
import { createNodeMaia } from './node.ts';
import reference from './reference.json';

let maia: Maia;
beforeAll(async () => {
	maia = await createNodeMaia();
});
afterAll(() => maia.dispose());

describe('encodeHistory', () => {
	it('repeats the start position in front of a short game', () => {
		const input = encodeHistory([START_FEN]);
		const e1 = 4 * 96;
		for (let slot = 0; slot < 8; slot++) expect(input[e1 + slot * 12 + 5]).toBe(1);
	});

	it('sees each position from its own side to move', () => {
		const fens = replay(START_FEN, ['e2e4' as Uci]);
		const input = encodeHistory(fens);
		// After 1.e4 Black is to move and sits at the bottom: its king on e1, as its own piece.
		expect(input[4 * 96 + 7 * 12 + 5]).toBe(1);
		// White's pawn on e4 is the opponent's pawn on e5 in Black's view.
		expect(input[(4 * 8 + 4) * 96 + 7 * 12 + 6]).toBe(1);
	});
});

describe('moveIndex', () => {
	it('flips moves for Black and puts promotions after the from-to pairs', () => {
		expect(moveIndex('e2e4' as Uci, false)).toBe(12 * 64 + 28);
		expect(moveIndex('e7e5' as Uci, true)).toBe(12 * 64 + 28);
		expect(moveIndex('a7a8q' as Uci, false)).toBe(4096);
		expect(moveIndex('h2h1n' as Uci, true)).toBe(MOVES - 1);
	});
});

describe('Maia', () => {
	it(
		'matches the official PyTorch model on its reference positions',
		{ timeout: 30_000 },
		async () => {
			for (const ref of reference) {
				const fens = replay(START_FEN, ref.moves as Uci[]);
				const { moves } = await maia.predict(fens, ref.elo, ref.opponentElo);
				for (const [i, [uci, p]] of ref.top.entries()) {
					expect(moves[i]![0], `${ref.moves.length} plies`).toBe(uci);
					expect(moves[i]![1]).toBeCloseTo(p as number, 3);
				}
				expect(moves.reduce((sum, [, p]) => sum + p, 0)).toBeCloseTo(1, 5);
			}
		}
	);

	it('plays more like a master at a master’s rating', async () => {
		// After 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4, 4.Nxe5 falls into a trap a weak player takes far more often.
		const fens = replay(START_FEN, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'c6d4'] as Uci[]);
		const take = async (elo: number) =>
			(await maia.predict(fens, elo, elo)).moves.find(([uci]) => uci === 'f3e5')![1];
		expect(await take(800)).toBeGreaterThan(await take(2400));
	});
});
