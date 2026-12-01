import type { BotId } from './roster.ts';

/**
 * How a bot picks moves. Move quality is measured in expected points for the bot (1 a win,
 * 0 a loss), so a pawn means more in a level position than when a rook ahead.
 */
export interface Style {
	/** The search that rates the candidate moves. `full` is the engine's best move, untouched. */
	readonly search: { readonly kind: 'nodes'; readonly nodes: number } | { readonly kind: 'full' };
	/** How many candidate moves the search rates; weak bots consider every move. */
	readonly candidates: number;
	/**
	 * Softmax temperature over each move's loss in expected points. Near 0 the bot plays the
	 * engine's choice; at 0.1 a move losing 0.1 points is played e^-1 as often as the best.
	 */
	readonly temperature: number;
	/** Chance per move of hope chess: rating its own moves as if the opponent had no reply. */
	readonly hope: number;
	/** Chance per move of a random legal move: the piece it simply forgot was there. */
	readonly random: number;
	/** Chance of not noticing a forced mate it could deliver. */
	readonly missMate: number;
	/** Expected points added to moves of a kind: the pull of captures, checks and pawn pushes. */
	readonly pull: { readonly capture: number; readonly check: number; readonly pawn: number };
	/** Plies from the start in which the bot follows the opening book. */
	readonly bookPlies: number;
	/** Book moves within this many expected points of the best book move are all in its repertoire. */
	readonly bookTolerance: number;
	/** Typical think time, in milliseconds, for a move that needs thought. */
	readonly paceMs: number;
}

const NO_PULL = { capture: 0, check: 0, pawn: 0 };

export const STYLES: Readonly<Record<string, Style>> = {
	pip: {
		search: { kind: 'nodes', nodes: 1_000 },
		candidates: 256,
		temperature: 0.25,
		hope: 0.6,
		random: 0.2,
		missMate: 0.7,
		pull: { capture: 0.05, check: 0.03, pawn: 0 },
		bookPlies: 2,
		bookTolerance: 0.3,
		paceMs: 1_400
	},
	juniper: {
		search: { kind: 'nodes', nodes: 1_500 },
		candidates: 256,
		temperature: 0.2,
		hope: 0.5,
		random: 0.12,
		missMate: 0.6,
		pull: { capture: 0.04, check: 0.02, pawn: 0.08 },
		bookPlies: 4,
		bookTolerance: 0.25,
		paceMs: 1_400
	},
	otto: {
		search: { kind: 'nodes', nodes: 2_000 },
		candidates: 256,
		temperature: 0.15,
		hope: 0.5,
		random: 0.06,
		missMate: 0.5,
		pull: { capture: 0.15, check: 0.03, pawn: 0 },
		bookPlies: 4,
		bookTolerance: 0.2,
		paceMs: 1_500
	},
	marisol: {
		search: { kind: 'nodes', nodes: 3_000 },
		candidates: 256,
		temperature: 0.12,
		hope: 0.35,
		random: 0.04,
		missMate: 0.4,
		pull: { capture: 0.04, check: 0.03, pawn: 0 },
		bookPlies: 8,
		bookTolerance: 0.15,
		paceMs: 1_700
	},
	bram: {
		search: { kind: 'nodes', nodes: 5_000 },
		candidates: 256,
		temperature: 0.08,
		hope: 0.25,
		random: 0.02,
		missMate: 0.3,
		pull: { capture: 0.03, check: 0.02, pawn: 0 },
		bookPlies: 8,
		bookTolerance: 0.12,
		paceMs: 1_900
	},
	noor: {
		search: { kind: 'nodes', nodes: 8_000 },
		candidates: 24,
		temperature: 0.06,
		hope: 0.15,
		random: 0.01,
		missMate: 0.2,
		pull: { capture: 0.03, check: 0.02, pawn: 0 },
		bookPlies: 10,
		bookTolerance: 0.1,
		paceMs: 2_100
	},
	felix: {
		search: { kind: 'nodes', nodes: 12_000 },
		candidates: 16,
		temperature: 0.045,
		hope: 0.1,
		random: 0.005,
		missMate: 0.15,
		pull: { capture: 0.03, check: 0.05, pawn: 0 },
		bookPlies: 10,
		bookTolerance: 0.08,
		paceMs: 2_200
	},
	ingrid: {
		search: { kind: 'nodes', nodes: 20_000 },
		candidates: 12,
		temperature: 0.03,
		hope: 0.05,
		random: 0,
		missMate: 0.1,
		pull: NO_PULL,
		bookPlies: 12,
		bookTolerance: 0.06,
		paceMs: 2_500
	},
	dante: {
		search: { kind: 'nodes', nodes: 30_000 },
		candidates: 10,
		temperature: 0.022,
		hope: 0.03,
		random: 0,
		missMate: 0.06,
		pull: { capture: 0.02, check: 0.01, pawn: 0 },
		bookPlies: 12,
		bookTolerance: 0.05,
		paceMs: 2_500
	},
	wen: {
		search: { kind: 'nodes', nodes: 50_000 },
		candidates: 8,
		temperature: 0.015,
		hope: 0,
		random: 0,
		missMate: 0.03,
		pull: NO_PULL,
		bookPlies: 20,
		bookTolerance: 0.04,
		paceMs: 2_800
	},
	sasha: {
		search: { kind: 'nodes', nodes: 80_000 },
		candidates: 6,
		temperature: 0.01,
		hope: 0,
		random: 0,
		missMate: 0.01,
		pull: NO_PULL,
		bookPlies: 16,
		bookTolerance: 0.03,
		paceMs: 3_000
	},
	theo: {
		search: { kind: 'nodes', nodes: 150_000 },
		candidates: 5,
		temperature: 0.005,
		hope: 0,
		random: 0,
		missMate: 0,
		pull: NO_PULL,
		bookPlies: 18,
		bookTolerance: 0.025,
		paceMs: 3_000
	},
	vega: {
		search: { kind: 'nodes', nodes: 400_000 },
		candidates: 4,
		temperature: 0.002,
		hope: 0,
		random: 0,
		missMate: 0,
		pull: NO_PULL,
		bookPlies: 20,
		bookTolerance: 0.02,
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
		bookTolerance: 0.015,
		paceMs: 2_500
	}
};

export function styleOf(id: BotId): Style {
	const style = STYLES[id];
	if (!style) throw new Error(`no style for bot ${id}`);
	return style;
}
