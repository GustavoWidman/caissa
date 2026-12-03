import { MAIA_RANGE } from '#lib/maia/index.ts';
import { BOTS, type BotId, type Personality } from './roster.ts';

/**
 * A bot's leanings, applied on top of the engine's values. Most are log-odds: a move with the
 * trait is played e^lean times as often as it would be. They are scaled by the bot's
 * temperature, floored at LEAN_FLOOR, so a strong bot leans only among moves close in value.
 */
export interface Lean {
	/** Moves that aim at the enemy king: checks, attacks around it, pawn storms. */
	readonly king: number;
	/** The share, 0 to 1, of the engine's verdict a bot forgives in a sacrifice on the king. */
	readonly sacrifice: number;
	/** Even trades of pieces; negative avoids them. Counts half again when the bot is ahead. */
	readonly trade: number;
	/** Per pawn of material a move wins, and against material it gives away. */
	readonly greed: number;
	/** Castling, and half as much for clearing the way to castle. */
	readonly castle: number;
	/** Moves that newly hit a loose piece, or a piece worth more than the attacker. */
	readonly threat: number;
	/** Odd but playable moves: flank pawns early, knights on the rim, early queen trips. */
	readonly odd: number;
	/** In the first 15 moves, offering a pawn for time. */
	readonly gambit: number;
	/**
	 * Traps: a move whose most natural reply loses. Above 0 the bot probes its best few
	 * candidates with a short search on that reply.
	 */
	readonly trap: number;
	/** Added to the trap lean, and taken from the trade lean, once the bot is clearly lost. */
	readonly swindle: number;
}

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
	readonly lean: Lean;
	/** Plies from the start in which the bot follows the opening book. */
	readonly bookPlies: number;
	/**
	 * Exponent on the book's popularity weights: above 1 the bot keeps to the most common moves,
	 * as players who know only the main lines do; below 1 it reaches for the rare ones.
	 */
	readonly bookSharpness: number;
	/** Book moves within this much value of the best book move are all playable. */
	readonly bookTolerance: number;
	/** Lines from the start, in SAN, that the bot steers toward while it follows the book. */
	readonly repertoire: readonly string[];
	/** How many times more likely than the book's most popular move a repertoire move is. */
	readonly repertoireBias: number;
	/** How far below the best book move's value a repertoire move may fall and still be played. */
	readonly repertoireSlack: number;
	/**
	 * How strongly the bot follows opening principles once it leaves the book early: the odds of
	 * a move scale by e^(openingSense × its principle score). 0 leaves the engine alone.
	 */
	readonly openingSense: number;
	/** Typical think time, in milliseconds, for a move that needs thought. */
	readonly paceMs: number;
	/** How much the think time varies, as a share of paceMs either side of it. */
	readonly paceSpread: number;
	/**
	 * Human-like move choice. When set, Maia 3 proposes the moves, as a player rated `elo` would
	 * play them, and the leanings reweight its probabilities. `temperature` below 1 sharpens Maia
	 * toward its favourite move. `guide` adds that many times the engine's value of each of
	 * Maia's likeliest moves, searched with this style's node budget: the 5M model alone plays
	 * well below the masters' ratings, and the guide makes up the difference among moves people
	 * actually play.
	 */
	readonly maia: {
		readonly elo: number;
		readonly temperature: number;
		readonly guide: number;
	} | null;
}

/** The smallest temperature leans are scaled by, so a near-perfect bot still shows its taste. */
export const LEAN_FLOOR = 0.08;

const NO_LEAN: Lean = {
	king: 0,
	sacrifice: 0,
	trade: 0,
	greed: 0,
	castle: 0,
	threat: 0,
	odd: 0,
	gambit: 0,
	trap: 0,
	swindle: 0
};

/**
 * The strength ladder without personality, one row per tuned rating. A rating in between takes
 * nodes, candidates and temperature on a log scale and the rest linearly.
 */
const LADDER = [
	// rating, nodes, candidates, temperature, hope, random, missMate, capture, check, book plies, book sharpness, book tolerance, opening sense, pace
	[250, 1_000, 256, 2.0, 0.8, 0.4, 0.85, 0.3, 0.2, 2, 2, 0.8, 1, 1_400],
	[400, 1_500, 256, 1.0, 0.5, 0.1, 0.5, 0.2, 0.1, 4, 2, 0.7, 1, 1_400],
	[600, 2_000, 256, 0.65, 0.38, 0.05, 0.35, 0.2, 0.2, 4, 1.8, 0.6, 1, 1_500],
	[800, 3_000, 256, 0.4, 0.22, 0.02, 0.25, 0.2, 0.15, 6, 1.6, 0.5, 1, 1_700],
	[1000, 5_000, 64, 0.27, 0.12, 0.01, 0.15, 0.15, 0.1, 8, 1.5, 0.4, 0, 1_900],
	[1200, 8_000, 24, 0.2, 0.07, 0.005, 0.1, 0.1, 0.05, 10, 1.4, 0.35, 0, 2_100],
	[1400, 10_000, 16, 0.165, 0.04, 0, 0.08, 0.1, 0.05, 12, 1.3, 0.3, 0, 2_200],
	[1600, 15_000, 12, 0.13, 0.025, 0, 0.05, 0, 0, 14, 1.2, 0.25, 0, 2_500],
	[1800, 20_000, 10, 0.125, 0.02, 0, 0.04, 0, 0, 14, 1.2, 0.2, 0, 2_500],
	[2000, 20_000, 8, 0.1, 0, 0, 0.02, 0, 0, 17, 1, 0.2, 0, 2_800],
	[2200, 22_000, 6, 0.09, 0, 0, 0.01, 0, 0, 20, 1, 0.2, 0, 3_000],
	[2500, 30_000, 5, 0.065, 0, 0, 0, 0, 0, 22, 1, 0.2, 0, 3_000],
	[2800, 120_000, 4, 0.025, 0, 0, 0, 0, 0, 24, 1, 0.2, 0, 3_000],
	[3100, 400_000, 3, 0.01, 0, 0, 0, 0, 0, 24, 1, 0.2, 0, 3_000],
	[3400, 800_000, 2, 0.005, 0, 0, 0, 0, 0, 24, 1, 0.2, 0, 3_000]
] as const;

/** Which columns of LADDER interpolate on a log scale. */
const LOG_COLUMNS = new Set([1, 2, 3]);

function ladderAt(rating: number): number[] {
	const top = LADDER.length - 1;
	const i = Math.max(
		0,
		LADDER.findLastIndex((row) => row[0] <= rating)
	);
	const low = LADDER[Math.min(i, top)]!;
	const high = LADDER[Math.min(i + 1, top)]!;
	const t =
		high[0] === low[0] ? 0 : Math.min(1, Math.max(0, (rating - low[0]) / (high[0] - low[0])));
	return low.map((a, column) => {
		const b = high[column]!;
		return LOG_COLUMNS.has(column) ? a * (b / a) ** t : a + (b - a) * t;
	});
}

/**
 * Maia's settings by strength, one row per tuned rating: rating, temperature, engine guide. The
 * 5M model sampled as it is plays near its rating input up to about 1300 and ever further below
 * it above, so stronger bots sharpen it and lean on the engine more. Below its lowest input,
 * 600, a bot tuned weaker samples Maia above temperature 1 instead.
 */
const MAIA_LADDER = [
	[300, 1.5, 0],
	[600, 1, 0],
	[1300, 1, 0],
	[1600, 0.5, 4],
	[2200, 0.5, 6],
	[2600, 0.5, 14],
	[3000, 0.5, 24]
] as const;

/** Maia's settings for a bot of this strength. */
export function maiaAt(rating: number): NonNullable<Style['maia']> {
	const i = Math.max(
		0,
		MAIA_LADDER.findLastIndex((row) => row[0] <= rating)
	);
	const low = MAIA_LADDER[i]!;
	const high = MAIA_LADDER[Math.min(i + 1, MAIA_LADDER.length - 1)]!;
	const t =
		high[0] === low[0] ? 0 : Math.min(1, Math.max(0, (rating - low[0]) / (high[0] - low[0])));
	return {
		elo: Math.min(MAIA_RANGE[1], Math.max(MAIA_RANGE[0], rating)),
		temperature: Number((low[1] + (high[1] - low[1]) * t).toFixed(3)),
		guide: Number((low[2] + (high[2] - low[2]) * t).toFixed(3))
	};
}

/** The style of a bot with no personality at the given strength. */
export function baseStyle(rating: number): Style {
	const [
		,
		nodes,
		candidates,
		temperature,
		hope,
		random,
		missMate,
		capture,
		check,
		plies,
		sharp,
		tolerance,
		sense,
		pace
	] = ladderAt(rating) as number[];
	return {
		search: { kind: 'nodes', nodes: Math.round(nodes! / 100) * 100 },
		candidates: Math.round(candidates!),
		temperature: Number(temperature!.toFixed(4)),
		hope: hope!,
		random: random!,
		missMate: missMate!,
		pull: { capture: capture!, check: check!, pawn: 0 },
		lean: NO_LEAN,
		bookPlies: Math.round(plies!),
		bookSharpness: sharp!,
		bookTolerance: tolerance!,
		repertoire: [],
		repertoireBias: 3,
		repertoireSlack: 0.4,
		openingSense: sense!,
		paceMs: Math.round(pace! / 50) * 50,
		paceSpread: 0.4,
		maia: null
	};
}

interface Flavour {
	readonly lean?: Partial<Lean>;
	readonly pull?: Partial<Style['pull']>;
	/** Added to the base book depth, in plies. */
	readonly bookPlies?: number;
	/** Multiplies the base book sharpness. */
	readonly bookSharpness?: number;
	/** Added to the base book tolerance. */
	readonly bookTolerance?: number;
	readonly repertoire?: readonly string[];
	readonly repertoireBias?: number;
	readonly repertoireSlack?: number;
	/** Added to the base opening sense. */
	readonly openingSense?: number;
	/** Multiplies the base pace. */
	readonly pace?: number;
	readonly paceSpread?: number;
}

/** How each personality bends the base style. */
export const PERSONALITIES: Readonly<Record<Personality, Flavour>> = {
	attacker: {
		lean: { king: 2, sacrifice: 0.8, trade: -1, threat: 0.3 },
		repertoire: [
			'e4 e5 f4',
			'e4 c5 Nf3 d6 d4',
			'e4 c5 Nf3 Nc6 d4',
			'e4 e6 d4 d5 Nc3',
			'e4 c6 d4 d5 e5',
			'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6',
			'd4 f5',
			'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'
		],
		pace: 0.8,
		paceSpread: 0.6
	},
	defender: {
		lean: { castle: 3, trade: 1.2, king: -0.3, greed: 0.2 },
		bookTolerance: 0.1,
		openingSense: 1,
		repertoire: [
			'd4 d5 Bf4',
			'd4 Nf6 Bf4',
			'e4 c6 d4 d5',
			'd4 d5 c4 e6',
			'd4 d5 c4 c6',
			'e4 e5 Nf3 Nc6 Bb5 Nf6'
		],
		paceSpread: 0.2
	},
	trickster: {
		lean: { trap: 3.5, swindle: 2, trade: -0.4, threat: 0.4 },
		repertoire: [
			'e4 e5 Nf3 Nc6 Bc4',
			'e4 e5 Nf3 Nc6 Bc4 Nd4',
			'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5',
			'd4 d5 c4 e5',
			'd4 Nf6 c4 e5',
			'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e5'
		],
		pace: 0.8,
		paceSpread: 0.7
	},
	gambiteer: {
		lean: { gambit: 2.5, king: 0.4, greed: -0.4 },
		openingSense: 1,
		repertoireBias: 20,
		repertoireSlack: 0.8,
		repertoire: [
			'e4 e5 f4',
			'e4 e5 d4 exd4 c3',
			'e4 c5 d4 cxd4 c3',
			'd4 Nf6 c4 c5 d5 b5',
			'd4 Nf6 c4 e5',
			'd4 d5 c4 e5',
			'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5',
			'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4'
		],
		paceSpread: 0.5
	},
	tactician: {
		lean: { threat: 2, king: 0.3 },
		repertoire: [
			'e4 e5 Nf3 Nc6 Bc4',
			'e4 c5 Nf3 d6 d4',
			'd4 Nf6 c4 e6 Nc3 Bb4',
			'e4 c5 Nf3 Nc6 d4',
			'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'
		],
		paceSpread: 0.6
	},
	grinder: {
		lean: { trade: 1.2, king: -0.2, castle: 0.5, odd: -0.5 },
		repertoire: [
			'd4 d5 c4',
			'd4 Nf6 c4 e6 g3',
			'c4',
			'd4 d5 c4 e6',
			'e4 c6 d4 d5',
			'd4 Nf6 c4 e6 Nf3 b6'
		],
		pace: 1.2,
		paceSpread: 0.3
	},
	materialist: {
		lean: { greed: 1.5, trade: 0.2 },
		repertoire: [
			'e4 e5 f4 exf4',
			'e4 d5 exd5 Qxd5',
			'e4 e5 d4 exd4',
			'd4 d5 c4 dxc4',
			'e4 c5 d4 cxd4 c3 dxc3',
			'e4 e5 Nf3 Nc6 d4 exd4 Nxd4'
		],
		paceSpread: 0.4
	},
	bookworm: {
		bookPlies: 8,
		bookSharpness: 1.4,
		bookTolerance: 0.1,
		repertoireBias: 10,
		repertoire: [
			'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
			'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
			'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3',
			'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7'
		],
		pace: 1.1,
		paceSpread: 0.3
	},
	wildcard: {
		lean: { odd: 1.2 },
		bookSharpness: 0.5,
		bookTolerance: 0.2,
		repertoireBias: 10,
		repertoireSlack: 0.6,
		repertoire: ['b3', 'Nc3', 'f4', 'g3', 'e4 Nc6', 'e4 b6', 'd4 b6', 'e4 d6', 'd4 Nc6'],
		paceSpread: 0.8
	}
};

/**
 * The style of a bot with this personality at this strength. A bot listed within Maia's range
 * plays with Maia at that strength; `listed` is the rating it is listed at, when the strength
 * is offset from it.
 */
export function styleFor(
	rating: number,
	personality: Personality,
	extra: Flavour = {},
	listed = rating
): Style {
	const base = baseStyle(rating);
	const human = listed >= MAIA_RANGE[0] && listed <= MAIA_RANGE[1];
	const flavour = PERSONALITIES[personality];
	const add = (key: 'bookPlies' | 'bookTolerance' | 'openingSense') =>
		base[key] + (flavour[key] ?? 0) + (extra[key] ?? 0);
	return {
		...base,
		pull: sum(base.pull, flavour.pull, extra.pull),
		lean: { ...NO_LEAN, ...flavour.lean, ...extra.lean },
		bookPlies: add('bookPlies'),
		bookSharpness: base.bookSharpness * (flavour.bookSharpness ?? 1) * (extra.bookSharpness ?? 1),
		bookTolerance: add('bookTolerance'),
		repertoire: extra.repertoire ?? flavour.repertoire ?? [],
		repertoireBias: extra.repertoireBias ?? flavour.repertoireBias ?? base.repertoireBias,
		repertoireSlack: extra.repertoireSlack ?? flavour.repertoireSlack ?? base.repertoireSlack,
		openingSense: add('openingSense'),
		paceMs: Math.round(base.paceMs * (flavour.pace ?? 1) * (extra.pace ?? 1)),
		paceSpread: extra.paceSpread ?? flavour.paceSpread ?? base.paceSpread,
		maia: human ? maiaAt(rating) : null
	};
}

function sum(base: Style['pull'], ...more: (Partial<Style['pull']> | undefined)[]): Style['pull'] {
	const out = { ...base };
	for (const m of more)
		for (const key of ['capture', 'check', 'pawn'] as const) out[key] += m?.[key] ?? 0;
	return out;
}

interface Tuning extends Flavour {
	/**
	 * Rating points added to the bot's listed rating to pick its base strength. It offsets what
	 * the personality costs or gains, so the bot plays at its listed rating.
	 */
	readonly strength?: number;
}

/** Per-bot tuning on top of the personality. Bots not listed take the defaults. */
const TUNING: Readonly<Record<string, Tuning>> = {
	juniper: {
		strength: 310,
		pull: { pawn: 0.5 },
		repertoire: ['e4 e5 f4', 'e4 c5 c3', 'e4 e6 d4 d5', 'd4 d5 c4', 'd4 Nf6 c4', 'd4 f5', 'e4 c5']
	},
	otto: { strength: -260, pull: { capture: 0.4 } },
	felix: { pull: { check: 0.1 } },
	wen: {
		repertoire: [
			'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3',
			'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
			'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3'
		]
	},
	pip: { strength: 170 },
	tobi: { strength: -330 },
	hana: { strength: 50 },
	ravi: { strength: 290 },
	elif: { strength: 310 },
	chiara: { strength: 40 },
	rustam: { strength: 270 },
	mateus: { strength: 230 },
	henrik: { strength: -80 },
	marisol: { strength: -90 },
	kasia: { strength: -230 },
	bram: { strength: -140 },
	diego: { strength: -70 },
	saoirse: { strength: 60 },
	bogdan: { strength: -50 },
	yuki: { strength: -40 },
	tariq: { strength: -160 },
	mei: { strength: -50 },
	oksana: { strength: 60 },
	lars: { strength: 80 },
	imani: { strength: 70 },
	zara: { strength: -160 },
	ingrid: { strength: -130 },
	anouk: { strength: -190 },
	esperanza: { strength: -100 },
	arjun: { strength: 80 }
};

const FULL: Style = {
	...baseStyle(3200),
	search: { kind: 'full' },
	candidates: 1,
	temperature: 0,
	paceMs: 2_500
};

export const STYLES: Readonly<Record<string, Style>> = Object.fromEntries(
	BOTS.map((bot) => {
		if (!bot.personality) return [bot.id, FULL];
		const tuning = TUNING[bot.id] ?? {};
		const strength = bot.rating + (tuning.strength ?? 0);
		return [bot.id, styleFor(strength, bot.personality, tuning, bot.rating)];
	})
);

export function styleOf(id: BotId): Style {
	const style = STYLES[id];
	if (!style) throw new Error(`no style for bot ${id}`);
	return style;
}
