import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_THINK_MS, MIN_THINK_MS } from '#lib/bots/choose.ts';
import type { BotId } from '#lib/bots/roster.ts';
import { loadOpeningBook, type OpeningBook } from '#lib/chess/openings.ts';
import {
	START_FEN,
	epdOf,
	legalMoves,
	parseFenText,
	play,
	positionOf,
	turnOf
} from '#lib/chess/position.ts';
import type { Evaluation, Fen, Score, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { Maia } from '#lib/maia/index.ts';
import { mulberry32 } from '#lib/random.ts';
import type { SoundKind } from '#lib/sound/index.ts';
import { DEFAULT_ASSISTS } from '#lib/store/defaults.ts';
import type { Assists, GameId, GameRecord, TimeControl } from '#lib/store/index.ts';
import {
	ANALYSIS_DEPTH,
	FLOURISH_RESERVE_MS,
	GameSession,
	flourishHoldMs,
	type LiveState,
	type GameCopy,
	type PlayedMove,
	type SessionDeps
} from './session.svelte.ts';

const OFF: Assists = {
	evalBar: false,
	annotations: false,
	undefended: false,
	pinned: false,
	checkable: false,
	trapped: false,
	coach: false,
	hints: false,
	takebacks: false
};

const ENDGAME = parseFenText('4k3/8/8/8/8/8/4P3/4K2R w K - 0 1')!;

function fakeEngine(scores: ReadonlyMap<string, number>): Engine {
	return {
		async search({ fen, multiPv = 1 }) {
			const sign = turnOf(fen) === 'white' ? 1 : -1;
			const here = scores.get(epdOf(fen)) ?? 0;
			const lines = legalMoves(fen)
				.map((uci) => ({ uci, cp: scores.get(epdOf(play(fen, uci))) ?? here }))
				.sort((a, b) => sign * (b.cp - a.cp))
				.slice(0, multiPv)
				.map(({ uci, cp }) => ({ score: { kind: 'cp', cp } as Score, pv: [uci], depth: 12 }));
			const mated = positionOf(fen).isCheckmate();
			const score: Score =
				lines[0]?.score ??
				(mated
					? { kind: 'mate', winner: turnOf(fen) === 'white' ? 'black' : 'white', moves: 0 }
					: { kind: 'cp', cp: 0 });
			return { fen, depth: 12, score, lines } satisfies Evaluation;
		},
		newGame: async () => undefined,
		dispose: () => undefined
	};
}

function slowEngine(scores: ReadonlyMap<string, number>): Engine {
	const engine = fakeEngine(scores);
	return {
		...engine,
		async search(request, { signal } = {}) {
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, 50);
				signal?.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
			});
			const result = await engine.search(request);
			if (!signal?.aborted) return result;
			return { ...result, depth: 3, lines: result.lines.map((line) => ({ ...line, depth: 3 })) };
		}
	};
}

const NO_BOOK: OpeningBook = {
	opening: () => undefined,
	isBook: () => false,
	continuations: () => []
};

function memoryLive() {
	const states = new Map<string, LiveState>();
	return {
		states,
		get: (id: string) => states.get(id),
		set: (id: string, state: LiveState) => void states.set(id, structuredClone(state)),
		clear: (id: string) => void states.delete(id)
	};
}

interface Harness {
	readonly deps: SessionDeps;
	readonly saved: GameRecord[];
	readonly sounds: SoundKind[];
	readonly live: ReturnType<typeof memoryLive>;
	readonly engines: { count: number };
}

function harness(scores: ReadonlyMap<string, number> = new Map()): Harness {
	const saved: GameRecord[] = [];
	const sounds: SoundKind[] = [];
	const live = memoryLive();
	const engines = { count: 0 };
	return {
		saved,
		sounds,
		live,
		engines,
		deps: {
			save: (game) => void saved.push(structuredClone(game)),
			startEngine: async () => {
				engines.count++;
				return fakeEngine(scores);
			},
			book: async () => NO_BOOK,
			random: mulberry32(7),
			sound: (kind) => void sounds.push(kind),
			live
		}
	};
}

function record(overrides: Partial<GameRecord> = {}): GameRecord {
	return {
		id: 'g1' as GameId,
		createdAt: Date.now(),
		updatedAt: Date.now(),
		deleted: false,
		white: { kind: 'human', name: 'You' },
		black: { kind: 'bot', botId: 'pip' as BotId, name: 'Pip', rating: 250 },
		startFen: START_FEN,
		moves: [],
		clocks: [],
		timeControl: null,
		assists: OFF,
		takebacks: 0,
		hints: 0,
		result: null,
		...overrides
	};
}

const sessions: GameSession[] = [];
function open(game: GameRecord, h: Harness): GameSession {
	const session = new GameSession(game, h.deps);
	sessions.push(session);
	session.start();
	return session;
}

const botMoves = () => vi.advanceTimersByTimeAsync(MAX_THINK_MS + 1_000);

beforeAll(() => loadOpeningBook());

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
	vi.setSystemTime(1_000_000);
});

afterEach(() => {
	for (const s of sessions.splice(0)) s.dispose();
	vi.useRealTimers();
});

describe('GameSession against a bot', () => {
	it('answers each move and saves both', async () => {
		const h = harness();
		const session = open(record(), h);
		expect(session.speech).toBe('Hi! Which one is the horse again?');
		expect(session.move('e2e4' as Uci)).toBe(true);
		expect(session.phase.kind).toBe('bot');
		await botMoves();
		expect(session.phase.kind).toBe('human');
		expect(session.record.moves).toHaveLength(2);
		expect(legalMoves(play(START_FEN, 'e2e4' as Uci))).toContain(session.record.moves[1]);
		expect(h.saved.at(-1)?.moves).toEqual(session.record.moves);
		expect(h.sounds[0]).toBe('start');
		expect(h.sounds.filter((s) => s !== 'start')).toHaveLength(2);
	});

	it('lets the review analyse ahead only while the player is to move, until it ends', async () => {
		const h = harness();
		const calls: { plies: number; idle: boolean }[] = [];
		let disposed = 0;
		const deps: SessionDeps = {
			...h.deps,
			reviewAhead: () => ({
				update: (fens, idle) => void calls.push({ plies: fens.length - 1, idle }),
				dispose: () => void disposed++
			})
		};
		const session = open(record(), { ...h, deps });
		expect(calls.at(-1)).toEqual({ plies: 0, idle: true });
		session.move('e2e4' as Uci);
		expect(calls.at(-1)).toEqual({ plies: 1, idle: false });
		await botMoves();
		expect(calls.at(-1)).toEqual({ plies: 2, idle: true });
		session.resign();
		expect(calls.at(-1)).toMatchObject({ idle: false });
		session.dispose();
		expect(disposed).toBe(1);
	});

	it('lends the review the bot’s engine once the bot has started it, and starts no other', async () => {
		const h = harness();
		let lend: (() => Promise<Engine> | undefined) | undefined;
		const deps: SessionDeps = {
			...h.deps,
			reviewAhead: (_, engine) => {
				lend = engine;
				return { update: () => undefined, dispose: () => undefined };
			}
		};
		const session = open(record(), { ...h, deps });
		expect(lend?.()).toBeUndefined();
		session.move('e2e4' as Uci);
		await botMoves();
		expect(session.record.moves).toHaveLength(2);
		expect(await lend?.()).toBeDefined();
		expect(h.engines.count).toBe(1);
	});

	it('ignores moves out of turn and illegal moves', async () => {
		const session = open(record(), harness());
		expect(session.move('e2e5' as Uci)).toBe(false);
		session.move('e2e4' as Uci);
		expect(session.move('d2d4' as Uci)).toBe(false);
		await botMoves();
		expect(session.record.moves).toHaveLength(2);
	});

	it('moves first when the human plays Black', async () => {
		const game = record({
			white: { kind: 'bot', botId: 'pip' as BotId, name: 'Pip', rating: 250 },
			black: { kind: 'human', name: 'You' }
		});
		const session = open(game, harness());
		expect(session.phase.kind).toBe('bot');
		await botMoves();
		expect(session.record.moves).toHaveLength(1);
		expect(session.phase.kind).toBe('human');
	});

	it('resumes after a reload on the bot’s turn', async () => {
		const h = harness();
		const first = open(record(), h);
		first.move('e2e4' as Uci);
		first.dispose();
		const again = open(h.saved.at(-1)!, h);
		expect(again.phase.kind).toBe('bot');
		await botMoves();
		expect(again.record.moves).toHaveLength(2);
		expect(again.phase.kind).toBe('human');
	});

	it('plays the end sound and the bot’s line when the game ends', async () => {
		const h = harness();
		const mateInOne = parseFenText('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1')!;
		const session = open(record({ startFen: mateInOne }), h);
		session.move('a1a8' as Uci);
		expect(session.phase).toEqual({
			kind: 'over',
			result: { winner: 'white', termination: 'checkmate' }
		});
		expect(session.speech).toBe('That was fun! You are really good.');
		expect(h.sounds.at(-1)).toBe('end');
		expect(h.saved.at(-1)?.result).toEqual({ winner: 'white', termination: 'checkmate' });
		expect(h.live.states.size).toBe(0);
	});

	it('allows an abort only before each side has moved', async () => {
		const session = open(record(), harness());
		session.move('e2e4' as Uci);
		await botMoves();
		expect(session.canAbort).toBe(false);
		session.abort();
		expect(session.phase.kind).toBe('human');

		const fresh = open(record({ id: 'g2' as GameId }), harness());
		fresh.abort();
		expect(fresh.record.result).toEqual({ winner: null, termination: 'aborted' });
	});

	it('resigns for the human', () => {
		const session = open(record(), harness());
		session.resign();
		expect(session.record.result).toEqual({ winner: 'black', termination: 'resignation' });
		expect(session.speech).toBe('Wait, I won? Can we play again?');
	});
});

describe('a bot that plays with Maia', () => {
	const bram = { kind: 'bot', botId: 'bram' as BotId, name: 'Bram', rating: 1000 } as const;
	/** Every legal move, equally likely. */
	const even: Maia = {
		predict: async (fens) => {
			const moves = legalMoves(fens.at(-1)!);
			return { moves: moves.map((uci) => [uci, 1 / moves.length] as const) };
		},
		dispose: () => undefined
	};
	const broken: Maia = {
		predict: () => Promise.reject(new Error('maia failed: its worker did not start')),
		dispose: () => undefined
	};

	/** A game past the book against Bram, with `startMaia` for Maia. */
	function against(startMaia: SessionDeps['startMaia']) {
		const h = harness();
		return open(record({ black: bram, startFen: ENDGAME }), {
			...h,
			deps: { ...h.deps, startMaia }
		});
	}

	afterEach(() => vi.restoreAllMocks());

	it('says nothing while Maia plays', async () => {
		const session = against(async () => even);
		session.move('e2e4' as Uci);
		await botMoves();
		expect(session.record.moves).toHaveLength(2);
		expect(session.maiaDown).toBe(false);
	});

	it('says so when Maia fails and the engine plays instead', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const session = against(async () => broken);
		session.move('e2e4' as Uci);
		await botMoves();
		expect(session.record.moves).toHaveLength(2);
		expect(session.maiaDown).toBe(true);
	});

	it('names what went wrong', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const session = against(async () => broken);
		session.move('e2e4' as Uci);
		await botMoves();
		expect(session.maiaError).toBe('maia failed: its worker did not start');
	});

	/** Plays `count` moves for White, each answered by the bot. */
	async function playMoves(session: GameSession, count: number) {
		for (let i = 0; i < count; i++) {
			session.move(legalMoves(session.liveFen)[0]!);
			await botMoves();
		}
	}

	it('starts Maia afresh on the next move after it fails, and says no more once it answers', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const starts: string[] = [];
		const disposed: string[] = [];
		const session = against(async () => {
			const name = starts.length === 0 ? 'broken' : 'fresh';
			starts.push(name);
			const maia = name === 'broken' ? broken : even;
			return { ...maia, dispose: () => void disposed.push(name) };
		});
		await playMoves(session, 1);
		expect(session.maiaDown).toBe(true);
		await playMoves(session, 1);
		expect(starts).toEqual(['broken', 'fresh']);
		expect(disposed).toEqual(['broken']);
		expect(session.maiaDown).toBe(false);
		expect(session.maiaError).toBeNull();
	});

	it('starts Maia afresh only once in a game, and plays from the engine after', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		let starts = 0;
		const session = against(async () => (starts++, broken));
		await playMoves(session, 4);
		expect(session.record.moves).toHaveLength(8);
		expect(starts).toBe(2);
		expect(session.maiaDown).toBe(true);
	});

	it('says so when Maia never starts', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const session = against(() => Promise.reject(new Error('the chunk did not load')));
		session.move('e2e4' as Uci);
		await botMoves();
		expect(session.record.moves).toHaveLength(2);
		expect(session.maiaDown).toBe(true);
	});
});

describe('premoves', () => {
	it('queue while the bot thinks and play one per turn as its moves land', async () => {
		const h = harness();
		const session = open(record(), h);
		session.move('e2e4' as Uci);
		expect(session.premove('g1f3' as Uci)).toBe(true);
		expect(session.premove('b1c3' as Uci)).toBe(true);
		expect(session.premoves.map((p) => p.uci)).toEqual(['g1f3', 'b1c3']);
		expect(h.sounds.at(-1)).toBe('premove');
		const until = async (plies: number) => {
			for (let waited = 0; waited < MAX_THINK_MS * 2; waited += MIN_THINK_MS / 4) {
				if (session.record.moves.length >= plies) break;
				await vi.advanceTimersByTimeAsync(MIN_THINK_MS / 4);
			}
			expect(session.record.moves).toHaveLength(plies);
		};
		await until(3);
		expect(session.record.moves[2]).toBe('g1f3');
		expect(session.premoves.map((p) => p.uci)).toEqual(['b1c3']);
		expect(session.phase.kind).toBe('bot');
		await until(5);
		expect(session.record.moves[4]).toBe('b1c3');
		expect(session.premoves.map((p) => p.uci)).toEqual([]);
	});

	it('drop the whole queue when the first turns illegal', async () => {
		const forced = parseFenText('k7/p6p/N7/7P/8/8/8/1RK5 w - - 0 1')!;
		const h = harness();
		const session = open(record({ startFen: forced }), h);
		session.move('c1d1' as Uci);
		session.premove('h5h6' as Uci);
		session.premove('d1e1' as Uci);
		await botMoves();
		expect(session.record.moves).toEqual(['c1d1', 'h7h6']);
		expect(session.premoves.map((p) => p.uci)).toEqual([]);
		expect(session.phase.kind).toBe('human');
		expect(h.sounds.at(-1)).toBe('illegal');
	});

	it('are refused on the human’s own turn, and dropped on a takeback or a look back', () => {
		const session = open(record({ assists: { ...OFF, takebacks: true } }), harness());
		expect(session.premove('e2e4' as Uci)).toBe(false);
		session.move('e2e4' as Uci);
		session.premove('d2d4' as Uci);
		session.view(0);
		expect(session.premoves.map((p) => p.uci)).toEqual([]);
		session.view(1);
		session.premove('d2d4' as Uci);
		session.takeback();
		expect(session.premoves.map((p) => p.uci)).toEqual([]);
	});
});

describe('clocks', () => {
	const blitz: TimeControl = { initialMs: 60_000, incrementMs: 2_000 };

	it('start once each side has moved, and add the increment', async () => {
		const session = open(record({ timeControl: blitz }), harness());
		session.move('e2e4' as Uci);
		await botMoves();
		expect(session.record.clocks).toEqual([60_000, 60_000]);
		expect(session.clockRunning).toBe(true);
		const left = session.clockMs('white')!;
		vi.advanceTimersByTime(5_000);
		expect(session.clockMs('white')).toBe(left - 5_000);
		session.move('d2d4' as Uci);
		expect(session.record.clocks[2]).toBe(left - 5_000 + 2_000);
	});

	it('flag the side whose time runs out', async () => {
		const session = open(record({ timeControl: blitz }), harness());
		session.move('e2e4' as Uci);
		await botMoves();
		await vi.advanceTimersByTimeAsync(61_000);
		expect(session.record.result).toEqual({ winner: 'black', termination: 'timeout' });
	});

	it('call it a draw when the side left on time cannot mate', async () => {
		const bare = parseFenText('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')!;
		const session = open(record({ startFen: bare, timeControl: blitz }), harness());
		session.move('e2e3' as Uci);
		await botMoves();
		await vi.advanceTimersByTimeAsync(61_000);
		expect(session.record.result).toEqual({ winner: null, termination: 'timeout' });
	});

	it('stand still at the time they showed when the game ends', async () => {
		const session = open(record({ timeControl: blitz }), harness());
		session.move('e2e4' as Uci);
		await botMoves();
		vi.advanceTimersByTime(5_000);
		const white = session.clockMs('white')!;
		const black = session.clockMs('black')!;
		session.resign();
		expect(session.clockMs('white')).toBe(white);
		vi.advanceTimersByTime(10_000);
		expect(session.clockMs('white')).toBe(white);
		expect(session.clockMs('black')).toBe(black);
	});

	it('show a flagged side out of time once the game is over', async () => {
		const session = open(record({ timeControl: blitz }), harness());
		session.move('e2e4' as Uci);
		await botMoves();
		await vi.advanceTimersByTimeAsync(61_000);
		expect(session.phase.kind).toBe('over');
		expect(session.clockMs('white')).toBe(0);
	});

	it('count the time away after a reload', async () => {
		const h = harness();
		const first = open(record({ timeControl: blitz }), h);
		first.move('e2e4' as Uci);
		await botMoves();
		const left = first.clockMs('white')!;
		first.dispose();
		vi.advanceTimersByTime(10_000);
		const again = open(h.saved.at(-1)!, h);
		expect(again.clockMs('white')).toBe(left - 10_000);
		expect(again.clockMs('black')).toBe(60_000);
	});
});

describe('the coach', () => {
	const blunder = 'h1h2' as Uci;
	const scores = new Map([[epdOf(play(ENDGAME, blunder)), -900]]);
	const coached = () => record({ startFen: ENDGAME, assists: { ...OFF, coach: true } });

	it('pauses on a blunder and undoes it on retry', async () => {
		const h = harness(scores);
		const session = open(coached(), h);
		session.move(blunder);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.phase.kind).toBe('coach');
		if (session.phase.kind !== 'coach') return;
		expect(session.phase.moveClass).toBe('blunder');
		expect(session.phase.move).toBe(blunder);
		await botMoves();
		expect(session.record.moves).toEqual([blunder]);
		session.retry();
		expect(session.phase.kind).toBe('human');
		expect(session.record.moves).toEqual([]);
		expect(session.record.takebacks).toBe(0);
	});

	it('lets the bot answer on continue', async () => {
		const session = open(coached(), harness(scores));
		session.move(blunder);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.phase.kind).toBe('coach');
		session.continue();
		await botMoves();
		expect(session.record.moves).toHaveLength(2);
		expect(session.phase.kind).toBe('human');
	});

	it('restores the pause after a reload, with the clock stopped', async () => {
		const opening = ['e2e3', 'e8d8'] as Uci[];
		const later = [...opening, blunder].reduce(play, ENDGAME);
		const h = harness(new Map([[epdOf(later), -900]]));
		const game = { ...coached(), timeControl: { initialMs: 60_000, incrementMs: 0 } };
		const first = open({ ...game, moves: opening, clocks: [60_000, 60_000] }, h);
		await vi.advanceTimersByTimeAsync(10);
		first.move(blunder);
		await vi.advanceTimersByTimeAsync(10);
		expect(first.phase.kind).toBe('coach');
		first.dispose();
		vi.advanceTimersByTime(30_000);
		const again = open(h.saved.at(-1)!, h);
		expect(again.phase.kind).toBe('coach');
		expect(again.clockMs('black')).toBe(60_000);
		again.continue();
		await botMoves();
		expect(again.record.moves).toHaveLength(4);
	});

	it('notes a mistake without stopping the game', async () => {
		const mistake = new Map([[epdOf(play(ENDGAME, blunder)), -170]]);
		const session = open(coached(), harness(mistake));
		session.move(blunder);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.judgements.get(0)?.class).toBe('mistake');
		expect(session.phase.kind).toBe('bot');
		await botMoves();
		expect(session.record.moves).toHaveLength(2);
		expect(session.coachNote?.moveClass).toBe('mistake');
	});

	it('does not stop the game for a good move', async () => {
		const session = open(coached(), harness(scores));
		session.move('h1h8' as Uci);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.phase.kind).toBe('bot');
		await botMoves();
		expect(session.phase.kind).toBe('human');
	});
});

describe('assists', () => {
	it('count hints and raise their level for the same position', async () => {
		const session = open(record({ assists: { ...OFF, hints: true } }), harness());
		await session.requestHint();
		expect(session.hint?.level).toBe(1);
		await session.requestHint();
		await session.requestHint();
		expect(session.hint?.level).toBe(3);
		expect(session.canHint).toBe(false);
		expect(session.record.hints).toBe(3);
	});

	it('refuse hints when they are off', async () => {
		const session = open(record(), harness());
		await session.requestHint();
		expect(session.hint).toBeNull();
		expect(session.record.hints).toBe(0);
	});

	it('take back your move and the bot’s reply', async () => {
		const session = open(record({ assists: { ...OFF, takebacks: true } }), harness());
		session.move('e2e4' as Uci);
		await botMoves();
		session.takeback();
		expect(session.record.moves).toEqual([]);
		expect(session.record.takebacks).toBe(1);
		expect(session.phase.kind).toBe('human');
	});

	it('take back your move while the bot thinks', async () => {
		const session = open(record({ assists: { ...OFF, takebacks: true } }), harness());
		session.move('e2e4' as Uci);
		session.takeback();
		expect(session.record.moves).toEqual([]);
		await botMoves();
		expect(session.record.moves).toEqual([]);
		expect(session.phase.kind).toBe('human');
	});

	it('keep every assist ever switched on in the record', () => {
		const session = open(record(), harness());
		expect(session.rated).toBe(true);
		session.setAssist('undefended', true);
		session.setAssist('undefended', false);
		expect(session.active.undefended).toBe(false);
		expect(session.record.assists.undefended).toBe(true);
		expect(session.rated).toBe(false);
	});

	it('judge moves for annotations', async () => {
		const scores = new Map([[epdOf(play(ENDGAME, 'h1h2' as Uci)), -900]]);
		const session = open(
			record({ startFen: ENDGAME, assists: { ...OFF, annotations: true } }),
			harness(scores)
		);
		session.move('h1h2' as Uci);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.judgements.get(0)?.class).toBe('blunder');
	});
});

describe('the bot’s lines', () => {
	it('react to the player’s blunder once the coach’s analysis judges it', async () => {
		const scores = new Map([[epdOf(play(ENDGAME, 'h1h2' as Uci)), -900]]);
		const session = open(
			record({ startFen: ENDGAME, assists: { ...OFF, annotations: true } }),
			harness(scores)
		);
		session.move('h1h2' as Uci);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.speech).toBe('Did you mean to do that?');
	});

	it('announce the bot’s check with every aid off', async () => {
		const forcedCheck = parseFenText('7k/5Q2/8/8/8/3p4/8/4K3 b - - 0 1')!;
		const session = open(record({ startFen: forcedCheck }), harness());
		await botMoves();
		expect(session.record.moves).toEqual(['d3d2']);
		expect(session.speech).toBe('Check! I think.');
	});
});

describe('analysis', () => {
	it('judges only from full-depth evaluations while the game moves on', async () => {
		const h = harness();
		const deps = { ...h.deps, startEngine: async () => slowEngine(new Map()) };
		const assists = { ...OFF, coach: true, annotations: true, evalBar: true, hints: true };
		const session = new GameSession(record({ assists }), deps);
		sessions.push(session);
		session.start();
		for (let turn = 0; turn < 4; turn++) {
			session.move(legalMoves(session.liveFen)[0]!);
			while (session.record.moves.length % 2) await vi.advanceTimersByTimeAsync(10);
			session.view(0);
			void session.requestHint();
			await vi.advanceTimersByTimeAsync(25);
			session.view(session.record.moves.length);
			await vi.advanceTimersByTimeAsync(25);
		}
		await vi.advanceTimersByTimeAsync(2_000);
		expect(session.judgements.size).toBe(session.record.moves.length);
		for (const evaluation of session.evaluations.values()) {
			expect(evaluation.depth).toBe(ANALYSIS_DEPTH);
			expect(evaluation.lines.every((line) => line.depth === ANALYSIS_DEPTH)).toBe(true);
		}
	});

	it('judges a move into positions already analysed at once', async () => {
		const assists = { ...OFF, annotations: true, takebacks: true };
		const session = open(record({ assists }), harness());
		session.move('e2e4' as Uci);
		await botMoves();
		expect(session.judgements.size).toBe(2);
		session.takeback();
		session.move('e2e4' as Uci);
		expect(session.judgements.has(0)).toBe(true);
	});

	it('pauses on a blunder played again after a retry', async () => {
		const scores = new Map([[epdOf(play(ENDGAME, 'h1h2' as Uci)), -900]]);
		const session = open(
			record({ startFen: ENDGAME, assists: { ...OFF, coach: true } }),
			harness(scores)
		);
		session.move('h1h2' as Uci);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.phase.kind).toBe('coach');
		session.retry();
		session.move('h1h2' as Uci);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.phase.kind).toBe('coach');
		expect(session.record.moves).toEqual(['h1h2']);
	});

	it('drops the analysis of positions a takeback leaves behind', async () => {
		const h = harness();
		const deps = { ...h.deps, startEngine: async () => slowEngine(new Map()) };
		const assists = { ...OFF, annotations: true, takebacks: true };
		const session = new GameSession(record({ assists }), deps);
		sessions.push(session);
		session.start();
		session.move('e2e4' as Uci);
		while (session.record.moves.length < 2) await vi.advanceTimersByTimeAsync(10);
		session.takeback();
		session.move('d2d4' as Uci);
		await vi.advanceTimersByTimeAsync(60);
		expect(session.judgements.has(0)).toBe(true);
		await vi.advanceTimersByTimeAsync(2_000);
		for (const evaluation of session.evaluations.values())
			expect(evaluation.depth).toBe(ANALYSIS_DEPTH);
	});
});

describe('draw offers', () => {
	it('are declined early in the game', async () => {
		const session = open(record(), harness());
		expect(await session.offerDraw()).toBe(false);
		expect(session.notice).toBe('Pip declines the draw.');
		expect(session.phase.kind).toBe('human');
	});

	it('are accepted in a long, level game', async () => {
		const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'] as Uci[];
		const moves = Array.from({ length: 10 }, () => shuffle).flat();
		const session = open(record({ moves }), harness());
		const accepted = session.offerDraw();
		await vi.advanceTimersByTimeAsync(10);
		expect(await accepted).toBe(true);
		expect(session.record.result).toEqual({ winner: null, termination: 'agreement' });
	});
});

describe('a game between two people', () => {
	const local = () =>
		record({
			white: { kind: 'human', name: 'You' },
			black: { kind: 'human', name: 'Friend' },
			assists: DEFAULT_ASSISTS
		});

	it('lets either colour move and starts no bot', async () => {
		const h = harness();
		const session = open(local(), h);
		expect(session.movable).toBe('both');
		session.move('e2e4' as Uci);
		expect(session.phase.kind).toBe('human');
		session.move('e7e5' as Uci);
		expect(session.record.moves).toEqual(['e2e4', 'e7e5']);
		session.takeback();
		expect(session.record.moves).toEqual(['e2e4']);
		session.resign();
		expect(session.record.result).toEqual({ winner: 'white', termination: 'resignation' });
		expect(session.rated).toBe(false);
	});

	it('agrees a draw at once', async () => {
		const session = open(local(), harness());
		expect(await session.offerDraw()).toBe(true);
	});
});

describe('browsing', () => {
	it('shows a past position and returns to the game', async () => {
		const session = open(record(), harness());
		session.move('e2e4' as Uci);
		await botMoves();
		session.view(0);
		expect(session.fen).toBe(START_FEN);
		expect(session.movable).toBeNull();
		session.view(2);
		expect(session.isLive).toBe(true);
		expect(session.fen).toBe(session.liveFen as Fen);
	});
});

describe('a game against a remote player', () => {
	const friend = (overrides: Partial<GameRecord> = {}) =>
		record({
			white: { kind: 'human', name: 'You' },
			black: { kind: 'friend', name: 'Bo' },
			...overrides
		});

	function remote(game: GameRecord, h = harness()) {
		const moved: PlayedMove[] = [];
		let flagged = 0;
		const session = open(game, {
			...h,
			deps: {
				...h.deps,
				remote: {
					moved: (m) => void moved.push(m),
					flagged: () => void flagged++
				}
			}
		});
		return { session, moved, flagged: () => flagged, h };
	}

	const copy = (moves: string[], rest: Partial<GameCopy> = {}): GameCopy => ({
		moves: moves as Uci[],
		clocks: [],
		takebacks: 0,
		result: null,
		...rest
	});

	it('sends each local move and waits for the other side', async () => {
		const { session, moved } = remote(friend());
		expect(session.vsRemote).toBe(true);
		expect(session.opponentName).toBe('Bo');
		expect(session.move('e2e4' as Uci)).toBe(true);
		expect(session.phase.kind).toBe('remote');
		expect(moved).toEqual([{ ply: 0, uci: 'e2e4', clockMs: null, thinkMs: 0 }]);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(session.record.moves).toHaveLength(1);
		expect(session.move('d2d4' as Uci)).toBe(false);
		session.follow(copy(['e2e4', 'e7e5']));
		expect(session.phase.kind).toBe('human');
		expect(session.record.moves).toEqual(['e2e4', 'e7e5']);
	});

	it('starts with the remote player to move when they have White', () => {
		const { session } = remote(
			friend({ white: { kind: 'friend', name: 'Bo' }, black: { kind: 'human', name: 'You' } })
		);
		expect(session.phase.kind).toBe('remote');
		expect(session.humanColor).toBe('black');
	});

	it('keeps the clocks the log gives, and runs the turn from when it began', async () => {
		const tc = { initialMs: 60_000, incrementMs: 1_000 };
		const { session, moved } = remote(friend({ timeControl: tc }));
		session.move('e2e4' as Uci);
		session.follow(copy(['e2e4', 'e7e5'], { clocks: [60_000, 60_000] }));
		await vi.advanceTimersByTimeAsync(5_000);
		session.move('g1f3' as Uci);
		expect(moved.at(-1)).toEqual({ ply: 2, uci: 'g1f3', clockMs: 56_000, thinkMs: 5_000 });
		// The log may lower this side's own time; the session takes it as it is.
		const lowered = [60_000, 60_000, 55_000, 50_000];
		session.follow(copy(['e2e4', 'e7e5', 'g1f3', 'b8c6'], { clocks: lowered }), Date.now() - 3_000);
		expect(session.record.clocks).toEqual(lowered);
		expect(session.clockMs('white')).toBe(52_000);
	});

	it('rolls a move back to the turn as the log began it, round trip and all', async () => {
		const tc = { initialMs: 60_000, incrementMs: 0 };
		const { session } = remote(friend({ timeControl: tc }));
		session.move('e2e4' as Uci);
		const two = copy(['e2e4', 'e7e5'], { clocks: [60_000, 60_000] });
		session.follow(two, Date.now());
		const began = Date.now();
		await vi.advanceTimersByTimeAsync(3_000);
		session.move('g1f3' as Uci);
		// The move goes out, and comes back refused two seconds later.
		await vi.advanceTimersByTimeAsync(2_000);
		session.follow(two, began);
		expect(session.record.moves).toHaveLength(2);
		expect(session.clockMs('white')).toBe(55_000);
		// A game halted and taken up again runs from where the caller says too.
		session.follow({ ...two, result: { winner: null, termination: 'error' } }, began);
		await vi.advanceTimersByTimeAsync(4_000);
		session.follow(two, Date.now() - 6_000);
		expect(session.phase.kind).toBe('human');
		expect(session.clockMs('white')).toBe(54_000);
	});

	it('lets the remote clock run past zero without ending the game, and flags its own', async () => {
		const tc = { initialMs: 10_000, incrementMs: 0 };
		const { session, flagged } = remote(friend({ timeControl: tc }));
		session.move('e2e4' as Uci);
		session.follow(copy(['e2e4', 'e7e5'], { clocks: [10_000, 10_000] }));
		session.move('g1f3' as Uci);
		await vi.advanceTimersByTimeAsync(15_000);
		expect(session.phase.kind).toBe('remote');
		expect(session.clockMs('black')).toBe(0);
		expect(session.remainingMs('black')).toBe(-5_000);
		const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6'];
		session.follow(copy(moves, { clocks: [10_000, 10_000, 10_000, 1_000] }));
		await vi.advanceTimersByTimeAsync(10_001);
		expect(session.record.result).toEqual({ winner: 'black', termination: 'timeout' });
		expect(flagged()).toBe(1);
	});

	it('plays a premove once the remote move lands', async () => {
		const { session, moved } = remote(friend());
		session.move('e2e4' as Uci);
		expect(session.premove('g1f3' as Uci)).toBe(true);
		session.follow(copy(['e2e4', 'e7e5']));
		await vi.advanceTimersByTimeAsync(0);
		expect(session.record.moves).toEqual(['e2e4', 'e7e5', 'g1f3']);
		expect(moved.map((m) => m.uci)).toEqual(['e2e4', 'g1f3']);
	});

	it('takes back only when the log does, never on its own', () => {
		const { session } = remote(friend({ assists: { ...OFF, takebacks: true } }));
		session.move('e2e4' as Uci);
		session.follow(copy(['e2e4', 'e7e5']));
		session.takeback();
		expect(session.record.moves).toHaveLength(2);
		expect(session.takebackSize).toBe(2);
		session.follow(copy(['e2e4'], { takebacks: 1 }));
		expect(session.phase.kind).toBe('remote');
		expect(session.record).toMatchObject({ moves: ['e2e4'], takebacks: 1 });
	});

	it('ends, and opens again, as the log says', () => {
		const { session } = remote(friend());
		session.move('e2e4' as Uci);
		session.follow(copy(['e2e4', 'e7e5']));
		session.move('g1f3' as Uci);
		const resigned = { winner: 'white', termination: 'resignation' } as const;
		session.follow(copy(['e2e4', 'e7e5'], { result: resigned }));
		expect(session.record.moves).toEqual(['e2e4', 'e7e5']);
		expect(session.phase).toEqual({ kind: 'over', result: resigned });
		expect(session.rated).toBe(false);
		session.follow(copy(['e2e4', 'e7e5']));
		expect(session.phase.kind).toBe('human');
		expect(session.record.result).toBeNull();
		expect(session.move('g1f3' as Uci)).toBe(true);
	});
});

describe('flourishHoldMs', () => {
	it('waits until the flourish ends', () => {
		expect(flourishHoldMs(1_800, 1_000, null)).toBe(800);
		expect(flourishHoldMs(1_800, 1_000, 60_000)).toBe(800);
	});

	it('never waits for one that has ended', () => {
		expect(flourishHoldMs(1_000, 1_200, null)).toBe(0);
	});

	it('keeps the bot clear of its last seconds', () => {
		expect(flourishHoldMs(1_800, 1_000, FLOURISH_RESERVE_MS + 300)).toBe(300);
		expect(flourishHoldMs(1_800, 1_000, FLOURISH_RESERVE_MS - 1)).toBe(0);
	});
});

describe('a flourish on your brilliant move', () => {
	/** Before Qg8+, a queen sacrifice into smothered mate that the bot must take. */
	const SMOTHER = parseFenText('5r1k/6pp/7N/3Q4/8/8/1qr2PPP/6K1 w - - 0 1')!;
	/** The same, two moves earlier, so that a clock runs by the sacrifice. */
	const EARLIER = parseFenText('5r1k/6pp/7N/3Q4/8/8/1qr2PPP/7K w - - 0 1')!;
	const OPENING = ['h1g1', 'c2c3'] as Uci[];
	const SAC = 'd5g8' as Uci;
	const scores = new Map(
		[SMOTHER, OPENING.reduce((fen, uci) => play(fen, uci), EARLIER)].map(
			(fen) => [epdOf(play(fen, SAC)), 400] as const
		)
	);
	const TIMING = { slideMs: 220, durationMs: 760 };
	const ENDS = TIMING.slideMs + TIMING.durationMs;

	/** An engine that takes `ms` over every search. */
	function delayed(ms: number): Engine {
		const engine = fakeEngine(scores);
		return {
			...engine,
			search: async (request, options) => {
				await new Promise((resolve) => setTimeout(resolve, ms));
				return engine.search(request, options);
			}
		};
	}

	function celebrating(timing: typeof TIMING | null = TIMING, searchMs = 0): Harness {
		const h = harness(scores);
		const deps: SessionDeps = {
			...h.deps,
			flourish: (cls) => (cls === 'brilliant' ? timing : null),
			...(searchMs ? { startEngine: async () => delayed(searchMs) } : {})
		};
		return { ...h, deps };
	}

	const badges = (overrides: Partial<GameRecord> = {}) =>
		record({ startFen: SMOTHER, assists: { ...OFF, annotations: true }, ...overrides });

	/** The game two moves in, Black's clock at `black`. */
	const timed = (black: number, overrides: Partial<GameRecord> = {}) =>
		badges({
			startFen: EARLIER,
			moves: OPENING,
			clocks: [60_000, black],
			timeControl: { initialMs: 60_000, incrementMs: 0 },
			...overrides
		});

	it("holds the bot's reply until the flourish ends", async () => {
		const session = open(badges(), celebrating());
		session.move(SAC);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.judgements.get(0)?.class).toBe('brilliant');
		await vi.advanceTimersByTimeAsync(ENDS - 100);
		expect(session.record.moves).toEqual([SAC]);
		await vi.advanceTimersByTimeAsync(400);
		expect(session.record.moves).toEqual([SAC, 'f8g8']);
	});

	it('replies at its own pace when no flourish plays', async () => {
		for (const [game, h] of [
			[badges(), celebrating(null)],
			[badges({ assists: OFF }), celebrating()],
			[badges(), harness(scores)]
		] as const) {
			const session = open(game, h);
			session.move(SAC);
			await vi.advanceTimersByTimeAsync(600);
			expect(session.record.moves).toEqual([SAC, 'f8g8']);
		}
	});

	it("spends the hold on the bot's clock", async () => {
		const session = open(timed(60_000), celebrating());
		await vi.advanceTimersByTimeAsync(10);
		session.move(SAC);
		await vi.advanceTimersByTimeAsync(ENDS + 200);
		expect(session.record.moves).toHaveLength(4);
		expect(session.record.clocks[3]).toBeLessThanOrEqual(60_000 - ENDS);
	});

	it('never holds the bot into its last seconds', async () => {
		const session = open(timed(FLOURISH_RESERVE_MS + 300), celebrating());
		await vi.advanceTimersByTimeAsync(10);
		session.move(SAC);
		await vi.advanceTimersByTimeAsync(10);
		expect(session.judgements.get(2)?.class).toBe('brilliant');
		await vi.advanceTimersByTimeAsync(500);
		expect(session.record.moves).toHaveLength(4);
		expect(session.record.clocks[3]).toBeGreaterThanOrEqual(FLOURISH_RESERVE_MS);
		expect(session.phase.kind).not.toBe('over');
	});

	it('does not hold for a verdict that comes after the reply', async () => {
		const session = open(badges(), celebrating(TIMING, 1_000));
		session.move(SAC);
		await vi.advanceTimersByTimeAsync(600);
		expect(session.record.moves).toEqual([SAC, 'f8g8']);
		await vi.advanceTimersByTimeAsync(3_000);
		expect(session.judgements.get(0)?.class).toBe('brilliant');
	});

	it("holds for a verdict the coach waits for, on the bot's clock alone", async () => {
		const assists = { ...OFF, annotations: true, coach: true };
		const session = open(timed(60_000, { assists }), celebrating(TIMING, 600));
		await vi.advanceTimersByTimeAsync(2_000);
		session.move(SAC);
		const moved = Date.now();
		while (!session.judgements.has(2)) await vi.advanceTimersByTimeAsync(10);
		const judged = Date.now();
		expect(judged - moved).toBeGreaterThan(500);
		expect(session.record.moves).toHaveLength(3);
		await vi.advanceTimersByTimeAsync(TIMING.durationMs - 100);
		expect(session.record.moves).toHaveLength(3);
		await vi.advanceTimersByTimeAsync(400);
		expect(session.record.moves).toHaveLength(4);
		// The bot thinks and waits out the flourish on its clock; the coach's wait is free.
		const spent = 60_000 - session.record.clocks[3]!;
		expect(spent).toBeGreaterThanOrEqual(TIMING.durationMs);
		expect(spent).toBeLessThan(judged - moved + TIMING.durationMs);
		expect(spent).toBeLessThan(TIMING.durationMs + 500);
	});
});
