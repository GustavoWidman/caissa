import type { BotId } from './roster.ts';

/**
 * How a bot picks moves. Moves are rated on the scale of `valueFor` in choose.ts: about one
 * unit per pawn near equality, ln(1 + pawns) beyond, so a knight dropped in a level game costs
 * 1.4 and a won game still rewards winning more material.
 */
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
	/** Book moves within this much value of the best book move are all in its repertoire. */
	readonly bookTolerance: number;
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
		bookTolerance: 0.8,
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
		bookTolerance: 0.7,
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
		bookTolerance: 0.6,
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
		bookPlies: 8,
		bookTolerance: 0.5,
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
		bookTolerance: 0.4,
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
		bookTolerance: 0.35,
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
		bookPlies: 10,
		bookTolerance: 0.3,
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
		bookPlies: 12,
		bookTolerance: 0.25,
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
		bookPlies: 12,
		bookTolerance: 0.2,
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
		bookPlies: 20,
		bookTolerance: 0.2,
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
		bookPlies: 16,
		bookTolerance: 0.15,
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
		bookPlies: 18,
		bookTolerance: 0.12,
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
		bookPlies: 20,
		bookTolerance: 0.1,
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
		bookPlies: 20,
		bookTolerance: 0.08,
		paceMs: 2_500
	}
};

export function styleOf(id: BotId): Style {
	const style = STYLES[id];
	if (!style) throw new Error(`no style for bot ${id}`);
	return style;
}
