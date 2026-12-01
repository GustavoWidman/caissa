import { describe, expect, it } from 'vitest';
import { game } from '#lib/store/fixtures.ts';
import { fromPgn, lineToPgn, pgnErrorMessage, toPgn } from './pgn.ts';
import { START_FEN, parseFenText } from './position.ts';
import type { Uci } from './types.ts';

const ucis = (text: string) => text.split(' ') as Uci[];

const SCHOLAR = ucis('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7');

describe('toPgn', () => {
	it('writes the headers and the movetext of a game against a bot', () => {
		const pgn = toPgn(
			game({
				id: 'g1',
				createdAt: Date.UTC(2026, 10, 3, 12),
				moves: SCHOLAR,
				result: { winner: 'white', termination: 'checkmate' }
			})
		);
		expect(pgn).toContain('[Event "Casual game"]');
		expect(pgn).toContain('[Site "caissa"]');
		expect(pgn).toContain('[Date "2026.11.03"]');
		expect(pgn).toContain('[White "You"]');
		expect(pgn).toContain('[Black "Bram"]');
		expect(pgn).toContain('[BlackElo "1000"]');
		expect(pgn).not.toContain('WhiteElo');
		expect(pgn).toContain('[Result "1-0"]');
		expect(pgn).toContain('[TimeControl "-"]');
		expect(pgn).toContain('[Termination "You won by checkmate"]');
		expect(pgn).not.toContain('[FEN');
		expect(pgn).toContain('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
	});

	it('adds clock comments to a timed game', () => {
		const pgn = toPgn(
			game({
				id: 'g2',
				moves: ucis('e2e4 e7e5'),
				clocks: [271_400, 299_000],
				timeControl: { initialMs: 300_000, incrementMs: 2_000 },
				result: null
			})
		);
		expect(pgn).toContain('[TimeControl "300+2"]');
		expect(pgn).toContain('[Result "*"]');
		expect(pgn).toContain('1. e4 { [%clk 0:04:31] } e5 { [%clk 0:04:59] } *');
	});

	it('writes FEN and SetUp for a game set up from a position', () => {
		const startFen = parseFenText('4k3/8/8/8/8/8/4P3/4K3 b - - 0 40')!;
		const pgn = toPgn(game({ id: 'g3', startFen, moves: ucis('e8d7 e2e4'), result: null }));
		expect(pgn).toContain('[SetUp "1"]');
		expect(pgn).toContain(`[FEN "${startFen}"]`);
		expect(pgn).toContain('40... Kd7 41. e4 *');
	});
});

describe('lineToPgn', () => {
	it('writes a line from a set-up position', () => {
		const startFen = parseFenText('4k3/8/8/8/8/8/4P3/4K3 b - - 0 40')!;
		expect(lineToPgn(startFen, ucis('e8d7 e2e4'))).toBe(
			`[Result "*"]\n[SetUp "1"]\n[FEN "${startFen}"]\n\n40... Kd7 41. e4 *\n`
		);
	});
});

describe('fromPgn', () => {
	it('reads back what toPgn writes', () => {
		const record = game({
			id: 'g4',
			moves: ucis('e2e4 c7c5 g1f3 d7d6 f1b5 c8d7 e1g1 d7b5'),
			clocks: [1, 2, 3, 4, 5, 6, 7, 8].map((s) => s * 10_000),
			timeControl: { initialMs: 600_000, incrementMs: 0 }
		});
		const parsed = fromPgn(toPgn(record));
		if (!parsed.ok) throw new Error(pgnErrorMessage(parsed.error));
		expect(parsed.game.startFen).toBe(START_FEN);
		expect(parsed.game.moves).toEqual(record.moves);
		expect(parsed.game.headers.get('White')).toBe('You');
		expect(parsed.game.headers.get('Result')).toBe('1-0');
	});

	it('reads a game from a custom position', () => {
		const record = game({
			id: 'g5',
			startFen: parseFenText('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')!,
			moves: ucis('e1c1 e8g8')
		});
		const parsed = fromPgn(toPgn(record));
		expect(parsed.ok && parsed.game.startFen).toBe(record.startFen);
		expect(parsed.ok && parsed.game.moves).toEqual(['e1c1', 'e8g8']);
	});

	it('drops comments, NAGs and variations, keeping the mainline', () => {
		const parsed = fromPgn(
			'[Event "?"]\n\n1. e4 {best by test} e5 $1 2. Nf3!? (2. f4 exf4 3. Nf3) Nc6 $14 3. Bb5 a6 *'
		);
		expect(parsed.ok && parsed.game.moves).toEqual(ucis('e2e4 e7e5 g1f3 b8c6 f1b5 a7a6'));
	});

	it('returns a typed error for garbage', () => {
		expect(fromPgn('')).toEqual({ ok: false, error: { kind: 'empty' } });
		expect(fromPgn('this is not chess at all')).toEqual({ ok: false, error: { kind: 'empty' } });
		const illegal = fromPgn('1. e4 e5 2. Ke3 *');
		expect(illegal).toEqual({ ok: false, error: { kind: 'illegal-move', ply: 2, san: 'Ke3' } });
		expect(!illegal.ok && pgnErrorMessage(illegal.error)).toBe('Move 2 (Ke3) is not legal.');
		const badFen = fromPgn('[SetUp "1"]\n[FEN "8/8/8/8/8/8/8/8 w - - 0 1"]\n\n*');
		expect(badFen.ok).toBe(false);
		expect(!badFen.ok && badFen.error.kind).toBe('position');
	});
});
