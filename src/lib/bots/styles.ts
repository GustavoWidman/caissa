import type { BotId } from './roster.ts';

export interface Style {
	/** The search that rates the candidate moves. `full` is the engine's best move, untouched. */
	readonly search: { readonly kind: 'nodes'; readonly nodes: number } | { readonly kind: 'full' };
	/** How many candidate moves the search rates; weak bots consider every move. */
	readonly candidates: number;
	/**
	 * Softmax temperature over the candidates' values. Near 0 the bot plays the engine's choice;
	 * at 0.5 a move half a unit worse is played e^-1 as often as the best.
	 */
	readonly temperature: number;
	/** Chance per move of hope chess: rating its own moves as if the opponent had no reply. */
	readonly hope: number;
	/** Chance per move of a random legal move: the piece it simply forgot was there. */
	readonly random: number;
	/** Chance of not noticing a mate it could deliver, mate in one included. */
	readonly missMate: number;
	/** Value added to moves of a kind: the pull of captures, checks and pawn pushes. */
	readonly pull: { readonly capture: number; readonly check: number; readonly pawn: number };
	/** Plies from the start in which the bot follows the opening book. */
	readonly bookPlies: number;
	/**
	 * Exponent on the book's popularity weights: above 1 the bot keeps to the most common moves,
	 * as players who know only the main lines do.
	 */
	readonly bookSharpness: number;
	/** Book moves within this much value of the best book move are all playable. */
	readonly bookTolerance: number;
	/** Lines from the start, in SAN, that the bot steers toward while it follows the book. */
	readonly repertoire: readonly string[];
	/**
	 * How strongly the bot follows opening principles once it leaves the book early: the odds of
	 * a move scale by e^(openingSense × its principle score). 0 leaves the engine alone.
	 */
	readonly openingSense: number;
	/** Typical think time, in milliseconds, for a move that needs thought. */
	readonly paceMs: number;
}

const NO_PULL = { capture: 0, check: 0, pawn: 0 };

export const STYLES: Readonly<Record<string, Style>> = {
	pip: {
		search: { kind: 'nodes', nodes: 1_000 },
		candidates: 256,
		temperature: 2.0,
		hope: 0.8,
		random: 0.4,
		missMate: 0.85,
		pull: { capture: 0.3, check: 0.2, pawn: 0 },
		bookPlies: 2,
		bookSharpness: 2,
		bookTolerance: 0.8,
		repertoire: [],
		openingSense: 1,
		paceMs: 1_400
	},
	juniper: {
		search: { kind: 'nodes', nodes: 1_500 },
		candidates: 256,
		temperature: 1.0,
		hope: 0.5,
		random: 0.1,
		missMate: 0.5,
		pull: { capture: 0.2, check: 0.1, pawn: 0.5 },
		bookPlies: 4,
		bookSharpness: 2,
		bookTolerance: 0.7,
		repertoire: ['e4 e5 f4', 'e4 c5 c3', 'e4 e6 d4 d5', 'd4 d5 c4', 'd4 Nf6 c4', 'd4 f5', 'e4 c5'],
		openingSense: 1,
		paceMs: 1_400
	},
	otto: {
		search: { kind: 'nodes', nodes: 2_000 },
		candidates: 256,
		temperature: 0.65,
		hope: 0.38,
		random: 0.05,
		missMate: 0.35,
		pull: { capture: 0.6, check: 0.2, pawn: 0 },
		bookPlies: 4,
		bookSharpness: 1.8,
		bookTolerance: 0.6,
		repertoire: [
			'e4 e5 f4 exf4',
			'e4 c5 d4 cxd4 c3 dxc3',
			'e4 d5 exd5 Qxd5',
			'e4 e5 d4 exd4',
			'd4 d5 c4 dxc4'
		],
		openingSense: 1,
		paceMs: 1_500
	},
	marisol: {
		search: { kind: 'nodes', nodes: 3_000 },
		candidates: 256,
		temperature: 0.4,
		hope: 0.22,
		random: 0.02,
		missMate: 0.25,
		pull: { capture: 0.2, check: 0.15, pawn: 0 },
		bookPlies: 6,
		bookSharpness: 1.6,
		bookTolerance: 0.5,
		repertoire: [],
		openingSense: 1,
		paceMs: 1_700
	},
	bram: {
		search: { kind: 'nodes', nodes: 5_000 },
		candidates: 64,
		temperature: 0.27,
		hope: 0.12,
		random: 0.01,
		missMate: 0.15,
		pull: { capture: 0.15, check: 0.1, pawn: 0 },
		bookPlies: 8,
		bookSharpness: 1.5,
		bookTolerance: 0.4,
		repertoire: [],
		openingSense: 0.75,
		paceMs: 1_900
	},
	noor: {
		search: { kind: 'nodes', nodes: 8_000 },
		candidates: 24,
		temperature: 0.2,
		hope: 0.07,
		random: 0.005,
		missMate: 0.1,
		pull: { capture: 0.1, check: 0.05, pawn: 0 },
		bookPlies: 10,
		bookSharpness: 1.4,
		bookTolerance: 0.35,
		repertoire: [],
		openingSense: 0.5,
		paceMs: 2_100
	},
	felix: {
		search: { kind: 'nodes', nodes: 10_000 },
		candidates: 16,
		temperature: 0.165,
		hope: 0.04,
		random: 0,
		missMate: 0.08,
		pull: { capture: 0.1, check: 0.15, pawn: 0 },
		bookPlies: 12,
		bookSharpness: 1.3,
		bookTolerance: 0.3,
		repertoire: [
			'e4 e5 f4',
			'e4 c5 Nf3 d6 d4',
			'e4 c5 Nf3 Nc6 d4',
			'e4 c5 Nf3 e6 d4',
			'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6',
			'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6'
		],
		openingSense: 0,
		paceMs: 2_200
	},
	ingrid: {
		search: { kind: 'nodes', nodes: 15_000 },
		candidates: 12,
		temperature: 0.13,
		hope: 0.025,
		random: 0,
		missMate: 0.05,
		pull: NO_PULL,
		bookPlies: 14,
		bookSharpness: 1.2,
		bookTolerance: 0.25,
		repertoire: [
			'd4 d5 c4',
			'd4 Nf6 c4',
			'd4 d5 Bf4',
			'd4 d5 Nf3 Nf6 Bf4',
			'd4 Nf6 Bf4',
			'e4 c6 d4 d5',
			'd4 d5 c4 e6',
			'd4 d5 c4 c6'
		],
		openingSense: 0,
		paceMs: 2_500
	},
	dante: {
		search: { kind: 'nodes', nodes: 20_000 },
		candidates: 10,
		temperature: 0.125,
		hope: 0.02,
		random: 0,
		missMate: 0.04,
		pull: { capture: 0.1, check: 0.05, pawn: 0 },
		bookPlies: 14,
		bookSharpness: 1.2,
		bookTolerance: 0.2,
		repertoire: [],
		openingSense: 0,
		paceMs: 2_500
	},
	wen: {
		search: { kind: 'nodes', nodes: 20_000 },
		candidates: 8,
		temperature: 0.1,
		hope: 0,
		random: 0,
		missMate: 0.02,
		pull: NO_PULL,
		bookPlies: 24,
		bookSharpness: 1,
		bookTolerance: 0.2,
		repertoire: [
			'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
			'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
			'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3'
		],
		openingSense: 0,
		paceMs: 2_800
	},
	sasha: {
		search: { kind: 'nodes', nodes: 22_000 },
		candidates: 6,
		temperature: 0.09,
		hope: 0,
		random: 0,
		missMate: 0.01,
		pull: NO_PULL,
		bookPlies: 20,
		bookSharpness: 1,
		bookTolerance: 0.2,
		repertoire: [],
		openingSense: 0,
		paceMs: 3_000
	},
	theo: {
		search: { kind: 'nodes', nodes: 30_000 },
		candidates: 5,
		temperature: 0.065,
		hope: 0,
		random: 0,
		missMate: 0,
		pull: NO_PULL,
		bookPlies: 22,
		bookSharpness: 1,
		bookTolerance: 0.2,
		repertoire: [],
		openingSense: 0,
		paceMs: 3_000
	},
	vega: {
		search: { kind: 'nodes', nodes: 120_000 },
		candidates: 4,
		temperature: 0.025,
		hope: 0,
		random: 0,
		missMate: 0,
		pull: NO_PULL,
		bookPlies: 24,
		bookSharpness: 1,
		bookTolerance: 0.2,
		repertoire: [],
		openingSense: 0,
		paceMs: 3_000
	},
	caissa: {
		search: { kind: 'full' },
		candidates: 1,
		temperature: 0,
		hope: 0,
		random: 0,
		missMate: 0,
		pull: NO_PULL,
		bookPlies: 24,
		bookSharpness: 1,
		bookTolerance: 0.2,
		repertoire: [],
		openingSense: 0,
		paceMs: 2_500
	}
};

export function styleOf(id: BotId): Style {
	const style = STYLES[id];
	if (!style) throw new Error(`no style for bot ${id}`);
	return style;
}
