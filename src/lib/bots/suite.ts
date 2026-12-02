import { parseFenText } from '#lib/chess/position.ts';
import type { Fen } from '#lib/chess/types.ts';

const fen = (text: string): Fen => {
	const parsed = parseFenText(text);
	if (!parsed) throw new Error(`bad suite position ${text}`);
	return parsed;
};

/**
 * Positions for measuring how bots play, not how well. They come from club games past the
 * opening book, so every bot plays them by its search and its leanings.
 */
export const SUITE = {
	/** Within about a pawn and a quarter for the side to move, at depth 12. */
	balanced: [
		'r3kb1r/pppb1ppp/2nq4/4p3/4B3/P2P2P1/1PP2P1P/R1BQK1NR w KQkq - 1 10',
		'r1bk1b1r/1ppp1ppp/p1n3qn/4p1N1/3P3P/P1N1P3/1BP2PP1/R2QKB1R b KQ - 0 11',
		'rn1qk2r/pb1pbppp/1p2pn2/2p5/4PP2/PPNB4/1BPP2PP/R2QK1NR b KQkq - 0 7',
		'r4rk1/pR3ppp/2nqbn2/2p1p3/3p4/P2PPNP1/P1PB1PBP/3Q1RK1 w - - 3 12',
		'rnbq1rk1/1p2ppb1/2p2npp/p2P4/3PP1P1/P6P/1P3PB1/RNBQK1NR b KQ - 0 9',
		'rnbqkbnr/ppp2p2/3p4/4p1P1/3P1p1p/7N/PPP1P1BP/RNBQK2R w KQkq - 0 7',
		'r1b1k2r/1p1pb1pp/1qn2n2/2p1p3/p1P1p3/P2P1NP1/1P2NPBP/R1BQK2R w KQkq - 0 11',
		'rnb1kb1r/2q1nppp/2p1p3/p2pP3/Pp5P/3P2P1/1PP1QPB1/RNB1K1NR w KQkq - 0 9',
		'r1bqk2r/pp3ppp/2np4/8/2P5/2P5/P3PPPP/R2QKBNR w KQkq - 0 9',
		'rnbqkb1r/pppppp2/5npp/8/P2PP3/2N2N2/1PP2P1P/R1BQKB1R b KQkq - 0 6',
		'r1bqk2r/pppn1pb1/3p2p1/3n2Pp/3P1B1P/N3P3/PP3P2/R2QKBNR w KQkq - 1 10',
		'rn1qkb1r/1b1pppp1/1p3n2/2p4p/p2P4/BPP1PN2/P3BPPP/RN1Q1RK1 b kq - 0 8',
		'2rqkb1r/3n1ppp/b3pn2/pp6/3N4/P3P3/1B1PBPPP/RN1QK2R b KQk - 3 12',
		'rnbqkb1r/pp3ppp/4pn2/3P4/1p6/P4N2/1BPP1PPP/RN1QKB1R b KQkq - 0 6',
		'rnb1kbnr/3pqppp/2p5/pp2p2Q/4P3/1BP5/PP1P1PPP/RNB1K1NR b KQkq - 0 6',
		'1nbqk2r/1p1p2pp/2p2p1n/1P2p3/3P4/2N5/2P1PPPP/3QKBNR w Kk - 0 10',
		'rnbqkb1r/1p1p1ppp/p1p2n2/8/5N2/3BB3/PPP2PPP/R2QK1NR b KQkq - 2 7',
		'r1bqkb1r/1pp1pppp/n7/2np4/7P/N2PP3/1BP2PP1/RQ2KBNR w KQkq - 1 9',
		'rn1qkbnr/5ppp/p1p1p3/1p1p1b2/3P1P2/P1P1PN2/1P2B1PP/RNBQK2R b KQkq - 0 7',
		'r2qk1nr/pppn1ppp/3b4/3p4/3P4/5RPB/PPP1P3/RNBQ2K1 b kq - 2 8',
		'rnbq1rk1/p3np2/1p1P2p1/2p3Pp/5p2/3P1N2/PR1NPPBP/3QK2R b K - 0 12',
		'r1bqk1nr/ppp2ppp/3b4/3pn3/1P2p3/PN6/1BPPPPPP/RN1QKB1R w KQkq - 6 7',
		'r1b1k1n1/ppp1ppb1/2n1q2r/8/P1N5/1Q1PPN2/1Pp2PP1/R1B1KB1R w KQq - 0 12',
		'r1b1kbnr/pp2pppp/n1p1q3/8/2p5/BPN5/P2PPP1P/R2QKBNR w KQkq - 4 8',
		'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP1B1PPP/R2QKB1R w KQ - 0 9',
		'r2q1rk1/1b2bppp/p2ppn2/1p6/3NP3/1BN1B3/PPP1QPPP/R4RK1 b - - 0 12',
		'2r3k1/pp3ppp/4p3/3n4/3P4/P4N2/1P3PPP/2R3K1 w - - 0 25'
	].map(fen),
	/** Balanced, with an even trade of pieces among the moves within about a third of a pawn of the best. */
	trades: [
		'r2q1rk1/1b1pbpp1/1p2pn1p/pBn5/4P3/PP3N2/1BPNQPPP/R4RK1 w - - 4 13',
		'2kr2nr/pppq1p2/2nbb2P/3p2P1/3P1B2/2PB1PN1/PP3K2/R2Q3R w - - 1 18',
		'2bqkb1r/1pp2ppp/5n2/3p4/1P6/8/2PPPPPP/BN1QKB1R w Kk - 1 9',
		'2rqkb1r/3p1ppp/P3pn2/8/4b3/1P2PN2/P2PKPPP/BNQ2B1R w k - 1 13',
		'r2q1rk1/ppp2ppp/2nn4/1B1p4/3P2b1/2PQ1N2/P1P2PPP/R1B2RK1 w - - 3 12',
		'r1bq1rk1/ppp1p1bp/2np4/5p2/2PPnB2/4PN2/PPQN1PPP/3RKB1R b K - 0 9',
		'2kr2n1/ppp3p1/2n5/3qpp2/Pb6/2NPBNPr/1PP1QP1P/R4RK1 b - - 7 16',
		'1r1q1rk1/pp2ppbp/2n1bnp1/3p4/P2N4/2N3P1/1PP1PPBP/R1BQ1RK1 b - - 3 11',
		'r2qk2r/ppp2ppp/2nb1n2/1B1p1b2/3P4/P3B2P/1PP2PP1/RN1QK1NR w KQkq - 3 8',
		'r4k2/2pqbpp1/p1n2n1r/1p1N1b2/3PpN1p/PB2P2P/1PQB1PP1/R3K2R b KQ - 3 16',
		'r2qr1k1/pp1nppbp/6p1/3P1P2/2PNb3/BQ2p3/P3B1PP/3R1RK1 b - - 0 18',
		'2rr2k1/p1q1bppp/8/1pn1pb2/4n3/BPP1PN1P/P2NBPP1/R1Q2RK1 w - - 0 16'
	].map(fen),
	/** Balanced, with a sacrifice on the king among the moves within about a pawn of the best. */
	sacrifices: [
		'br1qk2r/p4p2/1p2p2n/1N2b1p1/2PN4/1P4P1/PB2Q3/R4RK1 b k - 1 20',
		'rn3rk1/pQp2ppp/5n2/2b3q1/8/2PpPRPB/PP1P4/RNB3K1 w - - 1 12',
		'rn2kbnr/ppp3pp/3p4/4qb2/8/1P4P1/PBPPQ2P/RN2KBNR b KQkq - 1 8',
		'r1bq1rk1/1p2ppbp/1n1p2pn/pPp5/2PPN3/3BPN2/P4PPP/1RBQK2R b K - 3 10',
		'r2q1rk1/1pp2pp1/3b1n1p/pN3b2/2Pp4/PP1P4/R3BPPP/2BQR1K1 b - - 1 15',
		'rn1qkb1r/1b1p1ppp/p7/1pp5/3Nn3/1B2P3/PPPN1PPP/R1BQK2R w KQkq - 0 9',
		'r3kbnr/ppp3pp/4b3/3qpp2/3n4/3PNN2/PPP1QPPP/R1B1KB1R b KQkq - 5 8',
		'r1bqk1nr/1ppp1ppp/2n5/p1b1p3/QP6/2PP1N2/P2NPPPP/R1B1KB1R b KQkq - 0 6'
	].map(fen),
	/** The side to move is between two and a half and seven pawns down. */
	lost: [
		'r1b2r1k/pp1pq1bp/2p1n1p1/4N3/P3P2P/4B1P1/1PPQ1PB1/RN2R1K1 b - - 0 16',
		'rnbq1rk1/ppb1n1p1/2p2p2/6B1/2pPp3/Q1N4P/PP2PPB1/R3K1NR w KQ - 0 13',
		'r6r/ppp3p1/3b1nk1/3q3p/1P1p4/2PP2PB/P3P3/R1BQ2K1 w - - 3 16',
		'r1bq1k1r/1ppBbppp/5n2/p3N3/3PN3/5Q2/PPP2PPP/R1B1K2R b KQ - 2 10',
		'r2qk1nr/p6p/1pp5/3p1pp1/2PPp3/Q1P1P3/5PPP/2B1KBNR b Kkq - 1 12',
		'r1b1k2r/ppp2ppp/2np4/2b1P3/8/3N4/PPPK2PP/RNB2B1R b kq - 1 10',
		'r1b1k1nr/pp4pp/2p5/1Bbp4/1n1Qp1P1/5N2/P1q2P1P/R1B1R1K1 w kq - 1 14',
		'rn1qkbnr/pp3ppp/4p3/3p1b2/3P1P2/8/PP2P1BP/RNBQK1NR w KQkq - 1 7'
	].map(fen)
} as const;
