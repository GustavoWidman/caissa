import type { Color, EngineLine } from '#lib/chess/types.ts';
import type { MoveClass } from '#lib/review/index.ts';
import { cp, line, mate } from '#lib/review/fixtures.ts';

/** A move, the engine's lines around it, and what the coach's note on it must say. */
export interface CoachCase {
	readonly name: string;
	readonly fen: string;
	readonly move: string;
	readonly student: Color;
	readonly before: readonly EngineLine[];
	readonly after: readonly EngineLine[];
	readonly class: MoveClass;
	/** Text the headline and body must contain. */
	readonly says: readonly string[];
	/** Text they must not contain, beyond what no note may say. */
	readonly never: readonly string[];
}

/**
 * Engine lines come from Stockfish 19 lite at depth 16 (depth 12 and 18 for the two 5.e4
 * cases), cut to ten plies; `scripts/coach-probe.ts` prints a new case in this shape.
 */
export const CASES: readonly CoachCase[] = [
	{
		name: "pinned defender: the owner's Nimzo-Indian, 5.e4",
		fen: 'rnbqk2r/1ppp1ppp/4pn2/p2P4/1bP5/2N5/PP2PPPP/R1BQKBNR w KQkq - 0 5',
		move: 'e2e4',
		student: 'white',
		before: [
			line(cp(-8), 'c1d2 e8g8 e2e3 b8a6 g1f3 a6c5 d5e6 d7e6'),
			line(cp(-41), 'd5e6 b4c3 b2c3 f7e6 g1f3 b7b6 h2h4 e8g8 h4h5 h7h6')
		],
		after: [
			line(cp(-168), 'f6e4 g1e2 d8f6 c1e3 e4c3 e2c3 b4c3 b2c3 f6c3 e3d2'),
			line(cp(-98), 'b4c3 b2c3 f6e4 d1d4 e4f6 g1e2 d7d6 e2g3 b8d7')
		],
		class: 'mistake',
		says: [
			'Mistake. Your e4 pawn falls to Nxe4.',
			"Your knight on c3 can't take back, because the bishop on b4 pins it to your king.",
			'Bd2 breaks the pin'
		],
		never: []
	},
	{
		name: 'pinned defender: 5.e4 against a deeper search that prefers f3',
		fen: 'rnbqk2r/1ppp1ppp/4pn2/p2P4/1bP5/2N5/PP2PPPP/R1BQKBNR w KQkq - 0 5',
		move: 'e2e4',
		student: 'white',
		before: [
			line(cp(-11), 'f2f3 d7d6 e2e4 e8g8 g1e2 c7c6 a2a3 b4c5 c1g5 e6d5'),
			line(cp(-28), 'c1d2 e8g8 g2g3 d7d6 f1g2 b8d7 d5e6 f7e6 g1f3 e6e5')
		],
		after: [
			line(cp(-160), 'f6e4 g1e2 e8g8 c1e3 b8a6 d1c2 e4c3 e2c3 b4c5 e3c5'),
			line(cp(-98), 'b4c3 b2c3 f6e4 f1d3 e4c5 d3c2 d7d6 d1h5 b8d7 d5e6')
		],
		class: 'mistake',
		says: ['Your e4 pawn falls to Nxe4.', 'pins it to your king', 'f3 covers e4'],
		never: []
	},
	{
		name: 'pinned defender: taking the pawn the pin leaves loose',
		fen: 'rnbqk2r/1ppp1ppp/4pn2/p2P4/1bP1P3/2N5/PP3PPP/R1BQKBNR b KQkq - 0 5',
		move: 'f6e4',
		student: 'black',
		before: [
			line(cp(-151), 'f6e4 g1e2 e8g8 a2a3 b4c3 e2c3 e4c3 b2c3 b7b6 f1d3'),
			line(cp(-89), 'b4c3 b2c3 f6e4 f1d3 e4c5 d3c2 d7d6 d1h5 b8d7 g1f3')
		],
		after: [
			line(cp(-179), 'g1e2 e8g8 a2a3 d8f6 d1d4 f6d4 e2d4 b4c3 b2c3 e4c3'),
			line(cp(-181), 'd1d4 d8f6 d4f6 e4f6 c1d2 d7d6 a2a3 b4c3 d2c3 b8d7')
		],
		class: 'best',
		says: [
			'Best move. Nxe4 wins the white pawn on e4.',
			"The knight on c3 can't take back, because your bishop on b4 pins it to the white king."
		],
		never: []
	},
	{
		name: 'back rank: the rook cannot take back the queen',
		fen: '3r2k1/5ppp/8/3b4/8/8/3Q1PPP/4R1K1 w - - 0 1',
		move: 'd2d5',
		student: 'white',
		before: [
			line(cp(848), 'd2d5 d8c8 g2g4 c8f8 g4g5 g8h8 g1f1 h7h6'),
			line(cp(845), 'd2a5 d8f8 a5d5 g8h8 g2g4 h7h6 g1f1 f7f6 h2h4 f8b8')
		],
		after: [
			line(cp(996), 'd8b8 g2g4 h7h5 g4h5 b8f8 h2h4 g8h7 h5h6 g7h6 g1f1'),
			line(cp(1014), 'd8f8 h2h4 h7h6 g2g4 h6h5 d5h5 f8a8 g1f1 a8c8 g4g5')
		],
		class: 'best',
		says: [
			'Qxd5 wins the black bishop on d5.',
			"The rook on d8 can't take back, because Re8# would be a back-rank mate."
		],
		never: []
	},
	{
		name: 'back rank: the same capture, missed',
		fen: '3r2k1/5ppp/8/3b4/8/8/3Q1PPP/4R1K1 w - - 0 1',
		move: 'h2h3',
		student: 'white',
		before: [
			line(cp(1057), 'd2d5 d8f8 g2g4 h7h5 d5h5 f8c8 g1g2 c8d8 g2f1 d8b8'),
			line(cp(957), 'd2a5 d8f8 a5d5 g7g6 g2g4 g8g7 h2h4 f8c8 g1f1 c8c2')
		],
		after: [
			line(cp(672), 'g7g6 d2g5 f7f6 g5f6 d8a8 f6d6 d5f7 g2g4 h7h5 d6e5'),
			line(cp(692), 'h7h6 e1d1 f7f6 d2a5 d8d7 a5d5 d7d5 d1d5 g8f7 h3h4')
		],
		class: 'inaccuracy',
		says: [
			'You could have won the black bishop on d5.',
			'Qxd5 takes it.',
			'Re8# would be a back-rank mate'
		],
		never: []
	},
	{
		name: 'back rank: leaving it allows mate',
		fen: '3r2k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 1',
		move: 'd8d2',
		student: 'black',
		before: [
			line(cp(-2), 'f7f6 g2g4 d8d4 h2h3 g7g6 e1e7 h7h5 g4h5 g8f8 e7h7'),
			line(cp(1), 'f7f5 h2h3 h7h5 e1e5 g7g6 h3h4 d8d4 e5a5 d4h4 a5d5')
		],
		after: [
			line(mate('white', 1), 'e1e8'),
			line(cp(6), 'g2g4 g8f8 g1g2 d2d4 g2f3 d4d5 e1e4 g7g5 f3e2 f7f6')
		],
		class: 'blunder',
		says: ['Blunder. This allows mate.', 'White mates on the back rank with Re8#.'],
		never: []
	},
	{
		name: "back rank: the opponent's blunder",
		fen: '3r2k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 1',
		move: 'd8d2',
		student: 'white',
		before: [
			line(cp(-23), 'h7h5 h2h4 d8d4 e1e5 g7g6 e5e8 g8g7 e8e1 f7f5 g1f1'),
			line(cp(0), 'f7f5 h2h4 g8f7 e1a1 d8d4 a1a7 f7f6 a7a6 f6e7 a6a7')
		],
		after: [
			line(mate('white', 1), 'e1e8'),
			line(cp(13), 'g2g4 f7f5 g4f5 g8f7 e1e4 h7h5 g1g2 f7f6 e4a4 d2d8')
		],
		class: 'blunder',
		says: ['Black allows mate.', 'Can you find it? Re8# is mate.'],
		never: []
	},
	{
		name: 'back rank: a missed mate',
		fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
		move: 'h2h3',
		student: 'white',
		before: [
			line(mate('white', 1), 'd1d8'),
			line(cp(643), 'g1f1 g8f8 d1d5 f7f6 g2g4 f8e7 d5f5 e7d6 f5f3 d6c5')
		],
		after: [
			line(cp(648), 'g8f8 d1d8 f8e7 d8a8 h7h6 a8b8 e7d6 b8d8 d6e6 d8d1'),
			line(cp(666), 'g7g6 d1d8 g8g7 h3h4 h7h6 g2g4 g7h7 d8a8 h7g7 g1f1')
		],
		class: 'inaccuracy',
		says: ['You missed mate.', 'Rd8# is a back-rank mate.'],
		never: []
	},
	{
		name: 'double attack: a loose knight and mate on h7',
		fen: '5rk1/5ppp/8/n7/8/3B4/5PPP/3Q2K1 w - - 0 1',
		move: 'd1h5',
		student: 'white',
		before: [
			line(cp(714), 'd1h5 g7g6 h5a5 f8b8 g2g4 b8b3 a5d5 b3b4 g1g2 b4g4'),
			line(cp(664), 'd1a4 a5b7 a4e4 g7g6 e4b7 f8d8 d3f1 h7h5 b7c7 d8e8')
		],
		after: [
			line(cp(744), 'g7g6 h5a5 h7h5 a5d5 f8e8 g1f1 e8b8'),
			line(cp(752), 'h7h6 h5a5 f8c8 g2g4 g7g6 g1g2 c8c1 a5e5 g8h7 e5d5')
		],
		class: 'best',
		says: [
			'Qh5 attacks the black knight on a5 and threatens mate on h7.',
			'After 1.Qh5 g6 2.Qxa5, you have won a knight.'
		],
		never: []
	},
	{
		name: 'double attack: a loose rook and mate on g7',
		fen: '5rk1/r4ppp/8/8/8/8/1B3PPP/3Q2K1 w - - 0 1',
		move: 'd1d4',
		student: 'white',
		before: [
			line(cp(684), 'd1d4 f7f6 d4a7 f8c8 h2h4 c8d8 g1h2 h7h5 a7a2 g8h7'),
			line(cp(621), 'b2g7 g8g7 d1d4 g7g8 d4a7 f8e8 f2f4 e8d8 g2g4 h7h6')
		],
		after: [
			line(cp(736), 'f7f6 d4a7 f8d8 a7a2 g8h8 h2h4 h7h6 a2f7 d8d2 b2a3'),
			line(cp(786), 'a7a1 b2a1 f7f6 d4d5 g8h8 h2h4 h7h6 g1h2 h8h7 d5d7')
		],
		class: 'best',
		says: ['Qd4 attacks the black rook on a7 and threatens mate on g7.'],
		never: []
	},
	{
		name: 'double attack: missed',
		fen: '5rk1/r4ppp/8/8/8/8/1B3PPP/3Q2K1 w - - 0 1',
		move: 'h2h3',
		student: 'white',
		before: [
			line(cp(789), 'd1d4 f7f6 d4a7 h7h5 h2h4 f8d8 g1h2 d8d6 a7a2 g8h7'),
			line(cp(612), 'b2g7 g8g7 d1d4 g7g8 d4a7 f8e8 f2f4 e8e6 a7b8 g8g7')
		],
		after: [
			line(cp(351), 'f7f6 d1d5 g8h8 g1h2 f8e8 g2g4 a7a8 b2d4 e8d8 d5b7'),
			line(cp(356), 'a7a8 d1d4 f7f6 g1h2 f8d8 d4c5 d8f8 b2d4 g8h8 d4e3')
		],
		class: 'mistake',
		says: ['You missed a double attack.', 'threatens mate on g7'],
		never: []
	},
	{
		name: 'discovered check: the knight takes the queen',
		fen: '4k3/8/2q5/4N3/8/8/5PPP/4R1K1 w - - 0 1',
		move: 'e5c6',
		student: 'white',
		before: [
			line(cp(943), 'e5c6 e8d7 c6d4 d7d6 e1e3 d6c5 d4e2 c5b5 e3g3 b5b6'),
			line(cp(390), 'g2g3 c6d5 e5f3 e8f7 e1e3 d5d1 g1g2 f7f6')
		],
		after: [
			line(cp(908), 'e8d7 c6d4 d7d6 d4c2 d6c6 c2a3 c6b6 a3b1 b6b7 f2f3'),
			line(cp(961), 'e8f7 g1f1 f7f6 e1e3 f6g5 c6d4 g5h6 d4e2 h6g6 f2f3')
		],
		class: 'best',
		says: ['Nxc6+ uncovers check from your rook on e1.'],
		never: []
	},
	{
		name: 'discovered check: the bishop takes the rook',
		fen: 'r3k3/8/8/8/4B3/8/5PPP/4R1K1 w - - 0 1',
		move: 'e4a8',
		student: 'white',
		before: [
			line(cp(934), 'e4c6 e8f8 c6a8 f8g7 a8d5 g7f6 g1f1 f6g6 e1e2 g6g5'),
			line(cp(918), 'e4a8 e8f7 e1e3 f7f6 f2f3 f6f5 g1f1 f5g5 f1f2 g5f4')
		],
		after: [
			line(cp(1138), 'e8f7 f2f3 f7g6 a8d5 g6f6 e1e2 f6f5 g1f2 f5f6 f2g3'),
			line(cp(1138), 'e8f8 g1f1 f8f7 f2f3 f7g6 a8d5 g6h6 f1f2 h6h5 f2g3')
		],
		class: 'best',
		says: ['Bxa8+ uncovers check from your rook on e1.'],
		never: []
	},
	{
		name: 'double check: knight and rook',
		fen: '4k3/8/8/1q6/4N3/8/5PPP/4R1K1 w - - 0 1',
		move: 'e4d6',
		student: 'white',
		before: [
			line(cp(912), 'e4d6 e8f8 d6b5 f8g7 b5d4 g7f7 e1e2 f7g6 e2e6 g6g7'),
			line(cp(912), 'e4c3 e8f7 c3b5 f7f6 e1e3 f6g6 g1f1 g6f5 b5d4 f5f6')
		],
		after: [
			line(cp(905), 'e8f8 d6b5 f8g7 b5d4 g7f6 g1f1 f6g6 e1e3 g6g7 e3e4'),
			line(cp(1389), 'e8d7 d6b5 d7c6 b5a3 c6d5 h2h4 d5c5 a3b1 c5c6 e1e3')
		],
		class: 'best',
		says: ['Nd6+ is double check, so the king has to move.', 'you have won a queen'],
		never: []
	},
	{
		name: 'double check: the knight forks the queen too',
		fen: '4k3/7q/8/8/4N3/8/5PPP/4R1K1 w - - 0 1',
		move: 'e4f6',
		student: 'white',
		before: [
			line(cp(875), 'e4f6 e8f7 f6h7 f7g6 h7f6 g6f6 g1f1 f6g7 e1a1 g7h6'),
			line(cp(824), 'e4g5 h7e7 e1e7 e8e7 h2h3 e7d7 g5e4 d7c7 g1f1 c7d7')
		],
		after: [
			line(cp(892), 'e8f8 f6h7 f8f7 h7g5 f7f6 g5e4 f6e6 h2h3 e6e7 e4d2'),
			line(cp(892), 'e8f7 f6h7 f7g7 h7g5 g7f6 g5e4 f6e6 h2h3 e6e7 e1e3')
		],
		class: 'best',
		says: ['Nf6+ is double check', 'Nxh7'],
		never: ['forks']
	},
	{
		name: 'in-between move: the elephant trap',
		fen: 'r1bqkb1r/pppn1ppp/5n2/3p2B1/3P4/2N5/PP2PPPP/R2QKBNR w KQkq - 0 6',
		move: 'c3d5',
		student: 'white',
		before: [
			line(cp(32), 'e2e3 h7h6 g5f4 c7c6 f1d3 d7b6 d1c2 f8d6 g1e2 e8g8'),
			line(cp(23), 'd1c2 c7c6 e2e3 h7h6 g5h4 f8e7 f1d3 e8g8 g1f3 f8e8')
		],
		after: [
			line(cp(-484), 'f6d5 g5d8 f8b4 d1d2 b4d2 e1d2 e8d8 e2e4 d5e7 f1d3'),
			line(cp(60), 'c7c6 d5c3 d8b6 d1c2 b6d4 g1f3 d4b6 e2e4 h7h6 g5f4')
		],
		class: 'blunder',
		says: [
			'Blunder. Black wins',
			'in-between move',
			'After 7.Bxd8, Black plays Bb4+ first and takes on d8 only after that.'
		],
		never: []
	},
	{
		name: 'in-between move: a check on the open file',
		fen: '4r1k1/ppp2ppp/5n2/3p2B1/8/2N4P/PPP2PP1/4R1K1 w - - 0 1',
		move: 'g5f6',
		student: 'white',
		before: [
			line(cp(532), 'e1e8 f6e8 c3d5 f7f5 d5c3 a7a6 c3e2 g8f7 g1f1 e8d6'),
			line(cp(508), 'g1f1 e8e1 f1e1 f6e4 c3e4 d5e4 e1f1 g8f8 h3h4 a7a6')
		],
		after: [
			line(cp(-492), 'e8e1 g1h2 g7f6 c3d5 e1b1 b2b3 b1b2 a2a3 g8h8 d5c7'),
			line(cp(784), 'e8f8 f6g5 f7f6 g5d2 d5d4 c3e4 f8e8 g1f1 g8f7 b2b3')
		],
		class: 'blunder',
		says: [
			'in-between move',
			'Black plays Rxe1+ first and takes on f6 only after that.',
			'After 1.Bxf6 Rxe1+ 2.Kh2 gxf6 3.Nxd5, Black has won a rook for a pawn.'
		],
		never: []
	},
	{
		name: 'promotion: the b-pawn runs',
		fen: '8/8/1P2k3/8/8/8/8/7K w - - 0 1',
		move: 'b6b7',
		student: 'white',
		before: [
			line(cp(605), 'b6b7 e6d6 b7b8q d6c5 b8f4 c5b6 f4e5 b6c6 h1g2 c6b7'),
			line(cp(-3), 'h1g2 e6d6 b6b7 d6c7 b7b8q c7b8 g2h3 b8b7 h3h4 b7b6')
		],
		after: [
			line(cp(1112), 'e6d6 b7b8q d6c5 h1g1 c5d5 b8c7 d5e6 c7d8 e6e5 g1g2'),
			line(cp(1134), 'e6e5 b7b8q e5e4 b8d8 e4f4 d8d6 f4e4 h1g2 e4f5 g2f3')
		],
		class: 'great',
		says: ['The b-pawn runs through to b8 and promotes.'],
		never: []
	},
	{
		name: 'promotion: the c-pawn runs',
		fen: '8/8/2P5/5k2/8/8/8/K7 w - - 0 1',
		move: 'c6c7',
		student: 'white',
		before: [
			line(cp(601), 'c6c7 f5e5 c7c8q e5e4 c8g4 e4e3'),
			line(cp(0), 'a1b2 f5e6 b2c3 e6d6 c3d4 d6c6 d4e4 c6c5 e4f4 c5d4')
		],
		after: [
			line(cp(649), 'f5e5 a1b2 e5e6 c7c8q e6d6 c8f5 d6e7 f5e4 e7d6 b2c3'),
			line(cp(653), 'f5e6 c7c8q e6e5 c8g4 e5d6 g4f5 d6c6 a1b2 c6d6 f5e4')
		],
		class: 'great',
		says: ['The c-pawn runs through to c8 and promotes.'],
		never: []
	},
	{
		name: 'trapped piece: a knight on the rim',
		fen: '6k1/6pp/5p2/7n/8/4B1P1/5P1P/6K1 w - - 0 1',
		move: 'g3g4',
		student: 'white',
		before: [
			line(cp(435), 'g3g4 g8f7 g4h5 f7g8 g1g2 g8f8 g2g3 f8g8 g3g4 g8f7'),
			line(cp(2), 'g1g2 g7g5 g3g4 h5g7 h2h4 g5h4 g2h3 g8f7 h3h4')
		],
		after: [
			line(cp(513), 'h7h6 g1g2 g8f7 g4h5 f7f8 g2f3 f8g8 f3g3 g8h8'),
			line(cp(550), 'g8f7 g4h5 f7g8 g1g2 g8f7 e3c5 f7g8 g2g3 g8h8 g3f4')
		],
		class: 'great',
		says: ['Great move. g4 traps the black knight on h5.', 'It has no safe square.'],
		never: []
	},
	{
		name: 'trapped piece: missed',
		fen: '6k1/6pp/5p2/7n/8/4B1P1/5P1P/6K1 w - - 0 1',
		move: 'g1g2',
		student: 'white',
		before: [
			line(cp(572), 'g3g4 h5g3 h2g3 g8f7 g1g2 f7e6 g2f3 e6e5 g4g5 f6f5'),
			line(cp(5), 'h2h4 g7g6 g3g4 h5g7 e3d4 g7e8 g1g2 g8f7 g2g3 e8g7')
		],
		after: [
			line(cp(0), 'g7g6 e3h6 f6f5 g2f3 g8f7 h2h4 f7e6 h6e3 e6e5 e3h6'),
			line(cp(7), 'g7g5 g3g4 h5g7 h2h4 g5h4 g2h3 g8f7 h3h4 f7g6 f2f4')
		],
		class: 'miss',
		says: ['You could have trapped the black knight on h5.', 'g4 does it.'],
		never: []
	},
	{
		name: 'trapped piece: walking into it',
		fen: '6k1/6pp/5n2/4P3/8/4B1P1/5P1P/6K1 b - - 0 1',
		move: 'f6h5',
		student: 'black',
		before: [
			line(cp(332), 'f6d5 g1g2 g8f7 g2f3 f7e6 e3d4 g7g6 f3e4 d5e7 g3g4'),
			line(cp(344), 'f6d7 e3d4 d7b8 g1g2 b8c6 d4c3 g8f7 e5e6 f7f8 g2f3')
		],
		after: [
			line(cp(671), 'g3g4 h5f4 e3f4 g8f7 g1g2 f7e6 f4e3 e6d7 g2f3 d7e6'),
			line(cp(570), 'g1g2 g7g6 e3h6 h5g7 h6g7 g8g7 g2f3 g7f7 f3e4 f7e6')
		],
		class: 'mistake',
		says: ['g4 traps your knight on h5.', 'moves your knight on f6 to safety'],
		never: []
	},
	{
		name: 'removing the defender: the knight that guards e5',
		fen: '5rk1/ppp2ppp/2n5/1B2p3/8/5N1P/PPP2PP1/3R2K1 w - - 0 1',
		move: 'b5c6',
		student: 'white',
		before: [
			line(cp(577), 'b5c6 b7c6 f3e5 c6c5 g1f1 f8e8 d1e1 h7h6 e5d3 e8e1'),
			line(cp(555), 'd1e1 c6b4 e1d1 e5e4 f3e1 e4e3 f2f4 e3e2 b5e2 f8e8')
		],
		after: [
			line(cp(567), 'b7c6 f3e5 c6c5 g1f1 f8e8 e5d7 c5c4 d7e5 g8f8 e5c4'),
			line(cp(792), 'g7g6 c6b7 f8b8 b7d5 e5e4 f3e5 b8b2 d5f7 g8g7 f7c4')
		],
		class: 'best',
		says: [
			'Bxc6 removes the black knight on c6, which guarded the black pawn on e5.',
			'After 1.Bxc6 bxc6 2.Nxe5, you have won a pawn.'
		],
		never: []
	},
	{
		name: 'removing the defender: the knight that guards d5',
		fen: '6k1/ppp2ppp/5n2/3p2B1/8/2N4P/PPP2PP1/6K1 w - - 0 1',
		move: 'g5f6',
		student: 'white',
		before: [
			line(cp(564), 'g5f6 g7f6 c3d5 c7c6 d5f6 g8g7 f6e4 b7b5 g1f1 a7a5'),
			line(cp(496), 'g5e3 g8f8 e3a7 f8e7 a7d4 f6e4 c3b5 c7c5 d4e3 d5d4')
		],
		after: [
			line(cp(537), 'g7f6 c3d5 c7c5 g1f1 f6f5 d5e7 g8f8 e7f5 b7b5 f5e3'),
			line(cp(660), 'c7c5 f6e5 d5d4 c3e2 d4d3 c2d3 g8f8 e5c3 b7b6 g1f1')
		],
		class: 'best',
		says: ['Bxf6 removes the black knight on f6, which guarded the black pawn on d5.'],
		never: []
	},
	{
		name: 'overload: one knight guards two pieces',
		fen: '3q2k1/pppn1ppp/8/2n1b3/8/1N3NP1/P1P2P1P/1Q3BK1 w - - 0 1',
		move: 'b3c5',
		student: 'white',
		before: [
			line(cp(526), 'b3c5 d7c5 f3e5 d8d5 e5d3 c5d3 f1d3 h7h6 c2c4 d5d6'),
			line(cp(309), 'f3e5 d7e5 b3c5 d8d5 b1b7 d5c5 b7b8 c5f8 b8a7 e5f3')
		],
		after: [
			line(cp(501), 'd7c5 f3e5 d8d5 e5d3 c5d3 f1d3 g7g6 d3f1 b7b6 c2c4'),
			line(cp(574), 'e5d6 c5d7 d8d7 b1b7 d7a4 b7b8 d6f8 b8a8 a4c2 a8d5')
		],
		class: 'great',
		says: [
			'Nxc5 overloads the black knight on d7.',
			"It can't take back on c5 and still guard the black bishop on e5."
		],
		never: []
	},
	{
		name: 'overload: missed',
		fen: '3q2k1/pppn1ppp/8/2n1b3/8/1N3NP1/P1P2P1P/1Q3BK1 w - - 0 1',
		move: 'a2a3',
		student: 'white',
		before: [
			line(cp(524), 'b3c5 d7c5 f3e5 d8d5 e5g4 c5e4 b1e1 h7h5 f1d3 h5g4'),
			line(cp(291), 'f3e5 d7e5 b3c5 d8d5 b1b7 d5c5 b7a8 c5f8 a8a7 e5f3')
		],
		after: [
			line(cp(-157), 'e5d6 h2h4 d8e7 b3c5 d7c5 f1c4 h7h6 g1g2 a7a6 c4d5'),
			line(cp(-146), 'e5f6 b1e1 a7a6 e1b4 d8e7 b3c5 d7c5 a3a4 g7g6 f3d2')
		],
		class: 'miss',
		says: ['You missed an overloaded defender.'],
		never: []
	},
	{
		name: 'overload: the knight guards e8 and d5',
		fen: '4r1k1/ppp2ppp/5n2/3p2B1/8/2N4P/PPP2PP1/4R1K1 w - - 0 1',
		move: 'e1e8',
		student: 'white',
		before: [
			line(cp(533), 'e1e8 f6e8 c3d5 f7f5 g5e3 g8f7 e3a7 f7e6 d5f4 e6f7'),
			line(cp(497), 'e1e2 e8e2 c3e2 f6d7 e2d4 d7f8 g5f4 c7c6 f4e3 c6c5')
		],
		after: [line(cp(539), 'f6e8 c3d5 g7g6 d5b4 f7f5 h3h4 g8f7 g5e3 f7e6 b4d3')],
		class: 'best',
		says: ['Rxe8+ overloads the black knight on f6.', 'still guard the black pawn on d5'],
		never: []
	},
	{
		name: 'deflection: a pawn chases the defender',
		fen: '6k1/5ppp/2n5/4b3/1P6/2P2N2/5PPP/6K1 w - - 0 1',
		move: 'b4b5',
		student: 'white',
		before: [
			line(cp(98), 'b4b5 c6a7 f3e5 a7b5 c3c4 b5a3 c4c5 g8f8 g1f1 f8e7'),
			line(cp(-58), 'f3e5 c6e5 g1f1 e5g6 f1e2 g6f4 e2d2 g8f8 g2g3 f4d5')
		],
		after: [
			line(cp(90), 'c6a7 f3e5 a7b5 c3c4 b5a3 c4c5 g8f8 g1f1 f8e7 e5f3'),
			line(cp(200), 'e5c3 b5c6 c3a5 f3d4 g8f8 d4b5 f8e7 g1f1 e7e6 f2f3')
		],
		class: 'great',
		says: ['b5 drags the black knight on c6 away from the black bishop on e5.'],
		never: []
	},
	{
		name: 'deflection: on the other wing',
		fen: '6k1/5ppp/3n4/5b2/2P5/5PN1/B5PP/6K1 w - - 0 1',
		move: 'c4c5',
		student: 'white',
		before: [
			line(cp(543), 'c4c5 d6b7 g3f5 b7c5 a2c4 c5d7 f5e7 g8f8 e7c6 d7f6'),
			line(cp(242), 'g3f5 d6f5 g1f2 g8f8 a2b1 f5d6 b1d3 d6e8 f2e3 e8c7')
		],
		after: [
			line(cp(553), 'd6b7 g3f5 b7c5 f5d6 g8f8 d6f7 f8e7 f7e5 e7d6 f3f4'),
			line(cp(559), 'd6c8 g3f5 c8a7 a2b3 a7c6 b3a4 c6b4 c5c6 b4d5 f5g3')
		],
		class: 'great',
		says: ['c5 drags the black knight on d6 away from the black bishop on f5.'],
		never: []
	},
	{
		name: 'deflection: missed',
		fen: '6k1/5ppp/3n4/5b2/2P5/5PN1/B5PP/6K1 w - - 0 1',
		move: 'g1f2',
		student: 'white',
		before: [
			line(cp(551), 'c4c5 d6b7 g3f5 b7c5 f5d6 g8f8 d6f7 f8e7 f7e5 e7d6'),
			line(cp(234), 'g3f5 d6f5 g1f2 g8f8 a2b1 f5d6 b1d3 d6e8 f2e3 e8c7')
		],
		after: [
			line(cp(234), 'f5d7 f2e3 g8f8 c4c5 d6b5 a2c4 b5a7 g3e2 f8e7 e2d4'),
			line(cp(243), 'f5c8 c4c5 d6b5 a2c4 b5c7 f2e3 g8f8 g3h5 h7h6 e3d4')
		],
		class: 'mistake',
		says: ['You missed a deflection.'],
		never: []
	},
	{
		name: 'decoy: the king is lured into a knight fork',
		fen: '6k1/6pp/1q6/4N3/8/8/6PP/5R1K w - - 0 1',
		move: 'f1f8',
		student: 'white',
		before: [
			line(cp(563), 'f1f8 g8f8 e5d7 f8e7 d7b6 e7f6 h1g1 f6e7 b6c4 e7f7'),
			line(cp(-12), 'e5f3 b6b5 f1e1 g7g5 e1e5 b5f1 f3g1 f1f2 e5g5 g8f7')
		],
		after: [line(cp(565), 'g8f8 e5d7 f8e7 d7b6 e7f6 h1g1 f6g6 g1f2 g6f6 f2f3')],
		class: 'brilliant',
		says: [
			'Brilliant. You offer the rook.',
			'Rf8+ lures the black king to f8, where Nd7+ forks it.'
		],
		never: []
	},
	{
		name: 'decoy: the same idea on d8',
		fen: '4k2q/4p3/8/6N1/8/8/6PP/3R2K1 w - - 0 1',
		move: 'd1d8',
		student: 'white',
		before: [
			line(cp(736), 'd1d8 e8d8 g5f7 d8c8 f7h8 c8d7 h8g6 d7e6 g1f2 e6d6'),
			line(cp(18), 'g5f3 h8c3 h2h4 c3c5 g1h2 e8f7 d1e1 f7f6 e1e4 c5f5')
		],
		after: [line(cp(760), 'e8d8 g5f7 d8c8 f7h8 c8c7 h8g6 c7d6 g1f1 d6e6 g6e7')],
		class: 'brilliant',
		says: ['Rd8+ lures the black king to d8, where Nf7+ forks it.'],
		never: []
	},
	{
		name: 'outnumbered: two attackers on d5',
		fen: '6k1/ppp2ppp/5n2/3p4/8/1BN5/PPP2PPP/6K1 w - - 0 1',
		move: 'b3d5',
		student: 'white',
		before: [
			line(cp(516), 'b3d5 c7c6 d5f3 g8f8 g1f1 f8e7 c3d1 f6d5 c2c3 e7f6'),
			line(cp(474), 'c3d5 f6d5 b3d5 c7c6 d5e4 h7h6 g2g4 g8f8 c2c3 f8e7')
		],
		after: [
			line(cp(514), 'f6d5 c3d5 c7c6 d5e3 c6c5 g1f1 g8f8 e3f5 a7a6 f5d6'),
			line(cp(515), 'c7c6 d5c4 b7b5 c4e2 f6d5 c3d5 c6d5 e2b5 h7h6')
		],
		class: 'best',
		says: ['Bxd5 wins the black pawn on d5.', 'It has two attackers and only one defender.'],
		never: []
	},
	{
		name: 'outnumbered: two attackers on e4',
		fen: 'r2q1rk1/ppp2ppp/5n2/6B1/4p3/2N5/PPP1QPPP/R4RK1 w - - 0 12',
		move: 'c3e4',
		student: 'white',
		before: [
			line(cp(683), 'a1d1 d8e7 c3d5 e7e6 g5f6 c7c6 f6g7 c6d5 g7f8 a8f8'),
			line(cp(657), 'f1d1 d8e7 c3d5 e7e6 g5f6 c7c6 f6g7 c6d5 g7f8 a8f8')
		],
		after: [
			line(cp(709), 'f8e8 g5f6 e8e4 e2e4 d8f6 e4b7 a8d8 a1e1 h7h6 e1e3'),
			line(cp(742), 'd8d4 g5f6 g7f6 e2f3 a8d8 e4f6 g8h8 f6h5 d8d6')
		],
		class: 'best',
		says: ['Nxe4 wins the black pawn on e4.', 'It has two attackers and only one defender.'],
		never: []
	},
	{
		name: 'fork: the knight hits king and rook',
		fen: 'r3k3/8/8/1N6/8/8/4PPP1/4K3 w - - 0 1',
		move: 'b5c7',
		student: 'white',
		before: [
			line(cp(711), 'b5c7 e8e7 c7a8 e7d6 a8b6 d6e5 f2f3 e5d6 b6a4 d6e6'),
			line(cp(196), 'f2f3 e8d7 b5c3 a8a3 c3e4 d7e6 e1f2 e6d5 g2g3 d5d4')
		],
		after: [
			line(cp(755), 'e8f7 c7a8 f7g6 a8b6 g6g7 b6a4 g7g6 a4c5 g6h6 g2g4'),
			line(cp(755), 'e8f8 c7a8 f8f7 f2f3 f7e6 a8b6 e6f5 b6a4 f5e6 a4c5')
		],
		class: 'great',
		says: ['Great move. Nc7+ forks the black rook and king.', 'Nothing else wins material here.'],
		never: []
	},
	{
		name: 'undefended: a pawn left loose',
		fen: '6k1/5ppp/2n5/4b3/1P6/2P2N2/5PPP/6K1 w - - 0 1',
		move: 'g1f1',
		student: 'white',
		before: [
			line(cp(86), 'b4b5 c6a7 f3e5 a7b5 c3c4 b5a3 c4c5 g8f8 g1f1 f8e7'),
			line(cp(-66), 'f3e5 c6e5 g1f1 g8f8 f1e2 f8e7 f2f4 e5c6 e2d3 e7d6')
		],
		after: [
			line(cp(-372), 'e5c3 b4b5 c6d8 f1e2 g8f8 e2d3 c3a5 f3e5 f8e7 d3e4'),
			line(cp(-279), 'e5f6 b4b5 c6a5 f1e2 f6c3 e2d3 c3f6 d3e4 f6d8 e4d5')
		],
		class: 'blunder',
		says: ['Your pawn on c3 is undefended.', 'Black takes it with Bxc3.'],
		never: []
	},
	{
		name: 'no named pattern: the line and the material only',
		fen: 'r1bq1rk1/ppp2ppp/5n2/6B1/4p3/2N5/PPP2PPP/R2Q1RK1 w - - 0 12',
		move: 'c3e4',
		student: 'white',
		before: [
			line(cp(64), 'd1d8 f8d8 c3e4 c8f5 e4f6 g7f6 g5f6 d8d6 f6e5 d6c6'),
			line(cp(15), 'f1e1 h7h6 d1d8 f8d8 g5f6 g7f6 c3e4 f6f5 a1d1 d8d1')
		],
		after: [
			line(cp(-532), 'd8d1 e4f6 g7f6 a1d1 f6g5 d1d5 g8h8 d5c5 c8e6 b2b3'),
			line(cp(62), 'c8f5 e4f6 g7f6 d1d8 f8d8 g5f6 d8d6 f6e5 d6c6 c2c3')
		],
		class: 'blunder',
		says: [
			'Black wins a bishop for a pawn by force.',
			'The line runs 12.Nxe4 Qxd1 13.Nxf6+ gxf6 14.Raxd1 fxg5.'
		],
		never: ['fork', 'pin', 'skewer', 'trap', 'in-between', 'overload', 'deflect', 'lure', 'removes']
	},
	{
		name: 'positional: a pawn move that weakens',
		fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
		move: 'g2g4',
		student: 'white',
		before: [
			line(cp(36), 'e2e4 e7e5 g1f3 g8f6 d2d4 f6e4 d4e5 d7d5 e5d6 f8d6'),
			line(cp(26), 'd2d4 g8f6 c2c4 e7e6 g1f3 f8e7 b1c3 d7d5 c1f4 e8g8')
		],
		after: [
			line(cp(-121), 'd7d5 f1g2 b8c6 c2c4 d5d4 d2d3 c8g4 b2b4 d8d7 b4b5'),
			line(cp(-90), 'e7e5 d2d4 e5d4 f1g2 d7d5 d1d4 c8e6 c1f4')
		],
		class: 'mistake',
		says: ['e4 was better'],
		never: [
			'fork',
			'pin',
			'skewer',
			'trap',
			'in-between',
			'overload',
			'deflect',
			'lure',
			'removes',
			'wins',
			'falls'
		]
	},
	{
		name: 'positional: the king walks',
		fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
		move: 'e1e2',
		student: 'white',
		before: [
			line(cp(28), 'g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 c6a5 c4b5 c8d7'),
			line(cp(10), 'b1c3 g8f6 g1f3 b8c6 f1b5 f8d6 b5e2 e8g8 e1g1 f8e8')
		],
		after: [
			line(cp(-137), 'g8f6 b1c3 f8c5 e2e1 e8g8 d2d3 d7d5 f1e2 c7c6 c1g5'),
			line(cp(-132), 'f8c5 b1c3 g8f6 e2e1 e8g8 d2d3 d7d5 c3d5 f6d5 e4d5')
		],
		class: 'mistake',
		says: ['Nf3 develops with an attack on the black pawn on e5.'],
		never: ['fork', 'pin', 'trap', 'falls']
	}
];
