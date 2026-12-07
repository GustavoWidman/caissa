import { describe, expect, it } from 'vitest';
import type { Color, EngineLine, Score } from '#lib/chess/types.ts';
import { cp, evaluation, fen, judging, line, mate } from '#lib/review/fixtures.ts';
import { judgeMove } from '#lib/review/index.ts';
import { IN_PLAY_CHARS, explainMove, hintFor, inPlay } from './index.ts';

function explain(
	position: string,
	uci: string,
	before: EngineLine[],
	after: Score | EngineLine[],
	student: Color
) {
	const args = judging(fen(position), uci, before, after);
	const judgement = judgeMove(args);
	return { judgement, note: explainMove({ ...args, judgement, student }) };
}

const text = (note: { headline: string; body: string }) => `${note.headline} ${note.body}`;

describe('explaining a move', () => {
	const twoKnights = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
	const twoKnightsLines = [
		line(cp(23), 'd2d3 f8b4 c2c3 b4e7'),
		line(cp(9), 'f3g5 d7d5 e4d5 c6a5'),
		line(cp(2), 'd2d4 e5d4 e4e5 d7d5')
	];

	it('names the hanging piece, its square and the capture', () => {
		const { judgement, note } = explain(
			twoKnights,
			'c4a6',
			twoKnightsLines,
			[line(cp(-623), 'b7a6 b1c3 c8b7 e1g1')],
			'white'
		);
		expect(judgement.class).toBe('blunder');
		expect(note.tone).toBe('alarm');
		expect(note.headline).toBe('Blunder. Your bishop on a6 is undefended.');
		expect(note.body).toContain('bxa6');
		expect(note.shapes).toContainEqual({ kind: 'arrow', from: 'd2', to: 'd3', brush: 'best' });
		expect(note.shapes).toContainEqual({ kind: 'arrow', from: 'b7', to: 'a6', brush: 'threat' });
	});

	const scholar = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
	const scholarLines = [
		line(mate('white', 1), 'h5f7'),
		line(cp(-167), 'h5h4 c6d4 c4b3 a7a5'),
		line(cp(-221), 'h5g5 f6e4 g5d8 e8d8')
	];

	it('names the mating move that was missed', () => {
		const { note } = explain(
			scholar,
			'h5e2',
			scholarLines,
			[line(cp(-281), 'c6d4 e2d1 f6e4')],
			'white'
		);
		expect(note.headline).toContain('You missed mate.');
		expect(note.body).toBe('Qxf7# is mate.');
		expect(note.shapes).toContainEqual({ kind: 'arrow', from: 'h5', to: 'f7', brush: 'best' });
	});

	it('praises the mate itself', () => {
		const { note } = explain(scholar, 'h5f7', scholarLines, mate('white', 0), 'white');
		expect(note.tone).toBe('praise');
		expect(text(note)).toContain('Qxf7# is mate.');
	});

	it("speaks to the student about the opponent's blunder", () => {
		const { note } = explain(
			'r1bqkb1r/pppp1ppp/2n2n2/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 3',
			'c6e5',
			[line(cp(-6), 'f6e4 f1d3 d7d5'), line(cp(101), 'd7d5 e4e5 f6e4')],
			[line(cp(653), 'd4e5 f6e4 c1e3 f8c5')],
			'white'
		);
		expect(note.headline).toBe('Blunder. Black just left the knight on e5 loose.');
		expect(note.body).toBe(
			'Can you punish it? dxe5 wins it. After 3...Ne5 4.dxe5 Nxe4, you have won a knight for a pawn.'
		);
		expect(note.shapes).toContainEqual({ kind: 'arrow', from: 'd4', to: 'e5', brush: 'best' });
	});

	it("speaks to the student about the opponent's move that allows mate", () => {
		const { note } = explain(
			'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
			'g8f6',
			[line(cp(-29), 'g7g6 h5f3 g8f6'), line(cp(-9), 'd8e7 h5d1 f7f5')],
			[line(mate('white', 1), 'h5f7')],
			'white'
		);
		expect(note.headline).toBe('Blunder. Black allows mate.');
		expect(note.body).toBe('Can you find it? Qxf7# is mate.');
	});

	it('shows how a sacrifice works', () => {
		const { judgement, note } = explain(
			'5r1k/6pp/7N/3Q4/8/8/1qr2PPP/6K1 w - - 0 1',
			'd5g8',
			[
				line(mate('white', 2), 'd5g8 f8g8 h6f7'),
				line(mate('white', 4), 'h6f7 h8g8 f7h6 g8h8'),
				line(cp(-938), 'h2h4 g7h6')
			],
			[line(mate('white', 1), 'f8g8 h6f7')],
			'white'
		);
		expect(judgement.class).toBe('brilliant');
		expect(note.tone).toBe('praise');
		expect(note.headline).toBe('Brilliant. You offer the queen.');
		expect(note.body).toBe('It forces mate: 1.Qg8+ Rxg8 2.Nf7#.');
	});

	it('keeps a neutral tone for a good move and names the better one', () => {
		const { judgement, note } = explain(
			twoKnights,
			'f3g5',
			[line(cp(60), 'd2d3 f8b4'), line(cp(9), 'f3g5 d7d5')],
			cp(9),
			'white'
		);
		expect(judgement.class).toBe('good');
		expect(note.tone).toBe('neutral');
		expect(note.body).toContain('d3 was more precise.');
	});
});

describe('hints', () => {
	const fork = fen('r3k3/8/8/1N6/8/8/4PPP1/4K3 w - - 0 1');
	const forkEval = evaluation(fork, line(cp(732), 'b5c7 e8d7 c7a8'));

	it('names the idea without the move at level 1', () => {
		const hint = hintFor({ fen: fork, evaluation: forkEval, level: 1 });
		expect(hint.headline).toBe('There is a fork against the black rook and king.');
		expect(text(hint)).not.toContain('Nc7');
		expect(hint.shapes).toEqual([]);
	});

	it('points at the piece at level 2', () => {
		const hint = hintFor({ fen: fork, evaluation: forkEval, level: 2 });
		expect(hint.headline).toBe('Move your knight.');
		expect(hint.shapes).toEqual([{ kind: 'circle', square: 'b5', brush: 'best' }]);
	});

	it('gives the move at level 3', () => {
		const hint = hintFor({ fen: fork, evaluation: forkEval, level: 3 });
		expect(hint.headline).toBe('Play Nc7+.');
		expect(hint.body).toBe('Nc7+ forks the black rook and king.');
		expect(hint.shapes).toEqual([{ kind: 'arrow', from: 'b5', to: 'c7', brush: 'best' }]);
	});

	it('warns of the threat when the best move is quiet', () => {
		const backRank = fen('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1');
		const hint = hintFor({
			fen: backRank,
			evaluation: evaluation(backRank, line(cp(500), 'h7h6 a1a7')),
			level: 1
		});
		expect(hint.headline).toBe('White threatens mate.');
	});

	it('names a loose piece', () => {
		const loose = fen('4k3/8/8/4n3/3P4/8/8/4K3 w - - 0 1');
		const hint = hintFor({
			fen: loose,
			evaluation: evaluation(loose, line(cp(600), 'd4e5 e8e7')),
			level: 1
		});
		expect(hint.headline).toBe('The black knight on e5 is loose.');
	});
});

describe('in play', () => {
	it('says the headline and the first sentence where both fit a bubble', () => {
		const note = { headline: 'Best move.', body: 'Nf3 develops a piece. It also guards e5.' };
		expect(inPlay(note)).toEqual({ headline: 'Best move.', body: 'Nf3 develops a piece.' });
	});

	it('says the headline alone where the sentence would run past the bubble', () => {
		const long = `Qd4 ${'attacks the rook and threatens mate '.repeat(3)}on g7.`;
		const note = { headline: 'Mistake. You missed a double attack.', body: long };
		expect(note.headline.length + long.length).toBeGreaterThan(IN_PLAY_CHARS);
		expect(inPlay(note)).toEqual({ headline: note.headline, body: '' });
	});
});
