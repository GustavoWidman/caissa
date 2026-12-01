/**
 * Plays fixed games through the game screen's session against the 1000-rated bot with the coach
 * on, and checks every verdict the coach reaches on the human's moves against a reference
 * verdict from a depth-20 evaluation of the same positions.
 *
 *   bun --conditions=browser scripts/coach-check.ts [--games italian,london] [--think 1500]
 *                                                   [--reference 20] [--jobs 4] [--verbose]
 *
 * The bot's moves come from the game's move list, so every run sees the same positions.
 * Analysis runs on a real Stockfish through the session's own analysis loop, in real time, so
 * the coach's wait and the bot's think time interact as on screen. `--think` is how long the
 * human takes over each move. Prints each human move's live verdict, whether the coach paused,
 * the reference verdict, the evaluations behind any disagreement, every search the analysis
 * loop ran that stopped short of its depth, and a table of live classes against reference
 * classes. Exits 1 when the coach paused on a move the reference does not call a mistake,
 * blunder or miss, or called a move brilliant that the reference does not.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { compileModule } from 'svelte/compiler';
import type { BotId } from '#lib/bots/roster.ts';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import { START_FEN, legalMoves, replay, sanOf } from '#lib/chess/position.ts';
import type { Color, EngineLine, Evaluation, Fen, Score, Uci } from '#lib/chess/types.ts';
import type { Engine, SearchRequest } from '#lib/engine/index.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import { judgeMove, type MoveClass, type MoveJudgement } from '#lib/review/index.ts';
import { DEFAULT_ASSISTS } from '#lib/store/defaults.ts';
import type { GameId, GameRecord } from '#lib/store/index.ts';

// The session is a Svelte module: compile its runes for the browser, as the game screen runs it.
if (!import.meta.resolve('svelte/reactivity').includes('client')) {
	console.error('Run with `bun --conditions=browser`, so Svelte loads its browser runtime.');
	process.exit(2);
}
/** The part of Bun's runtime this script uses; the project carries no Bun types. */
declare const Bun: {
	plugin(plugin: {
		name: string;
		setup(build: {
			onLoad(
				options: { filter: RegExp },
				load: (args: { path: string }) => { contents: string; loader: 'js' }
			): void;
		}): void;
	}): void;
	Transpiler: new (options: { loader: 'ts' }) => { transformSync(code: string): string };
};
Bun.plugin({
	name: 'svelte-modules',
	setup(build) {
		build.onLoad({ filter: /\.svelte\.ts$/ }, ({ path }) => {
			const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(readFileSync(path, 'utf8'));
			const compiled = compileModule(js, { filename: path, generate: 'client' });
			return { contents: compiled.js.code, loader: 'js' };
		});
	}
});
const { GameSession, ANALYSIS_DEPTH } = await import('#lib/game/session.svelte.ts');

interface Game {
	/** The colour the human plays; the bot plays the other. */
	readonly human: Color;
	readonly moves: string;
}

/**
 * The first three hold a dropped b2 pawn, an early Nc3 and Bc4, and a pawn taken next to a
 * pinned knight. The rest are games of the 1400-rated bot against the 1000-rated one.
 */
const GAMES: Readonly<Record<string, Game>> = {
	italian: {
		human: 'white',
		moves:
			'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 b1c3 g8f6 d2d3 d7d6 c1g5 h7h6 g5h4 g7g5 h4g3 c8g4 h2h3 g4f3 d1f3 c6d4 f3d1 c7c6 e1g1 d8e7 c3a4 c5b6 a4b6 a7b6 c2c3 d4e6 c4e6 f7e6 d1b3 e8d7 b3b6 h8b8 f2f4 g5f4 g3f4 f6h5 f4h6 b8g8 f1f2 h5f4 h6f4 g8g2 f2g2 e5f4 b6b3'
	},
	london: {
		human: 'white',
		moves:
			'd2d4 d7d5 c1f4 c7c5 e2e3 b8c6 g1f3 g8f6 f1d3 d8b6 b1d2 b6b2 e1g1 c5c4 d3e2 c8f5 f3e5 e7e6 g2g4 f5g6 e5g6 h7g6 g4g5 f6d7 a1b1 b2c3 f4g3 b7b6 d2f3 f8e7 h2h4 e8c8 g1g2 h8h7 d1d2 c3d2 f3d2 d8h8 f1h1 f7f6 f2f4 f6g5 h4g5 h7h1 b1h1 h8h1 g2h1 e7d6 h1g2 c8c7'
	},
	nimzo: {
		human: 'black',
		moves:
			'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 d4d5 a7a5 e2e4 f6e4 f1e2 e8g8 d1d3 e6d5 c4d5 b4c3 b2c3 f8e8 c1e3 b7b6 e1c1 e4f6 e3g5 h7h6 c1d2 h6g5 e2g4 a5a4 c3c4 b8a6 d3c3 a4a3 g1h3 f6g4 d2c1 d8f6 c1c2 e8e2 d1d2 a6b4 c2b3 e2d2 c3f6 g4f6 d5d6 c7c5 h1f1 d2d3'
	},
	larsen: {
		human: 'white',
		moves:
			'b2b3 g8f6 d2d4 g7g5 c1g5 b8a6 e2e3 e7e6 h2h3 h8g8 g1f3 b7b5 c2c3 d7d6 g5f6 c8b7 d1d3 a6b4 c3b4 a8c8 f6d8 c8b8 d8c7 d6d5 d3b5 e8e7 c7b8 f8g7 b5b7 e7f6 f1d3 e6e5 b7c6 f6e7 c6d6 e7e8 d3b5'
	},
	saragossa: {
		human: 'white',
		moves:
			'c2c3 f7f5 a2a4 g8f6 g2g3 b8c6 g1h3 c6a5 b2b4 a5c6 e2e3 e7e6 f1g2 a7a6 d1b3 c6e7 e1g1 f6e4 c1b2 h7h5 a4a5 e4d2 b1d2 d7d5 f1d1 c7c6 d2f1 g7g6 d1d2 c8d7 g2h1 d8c7 a1d1 h8h6 h1g2 d5d4 e3e4 d4c3 b3c3 e8c8 c3c2 c7g3 h2g3 e6e5 f1e3 f5f4 g3f4 c6c5 b4b5 a6b5'
	},
	nimzowitsch: {
		human: 'white',
		moves:
			'b2b3 d7d5 g1f3 g8f6 c1b2 c7c5 e2e4 f6e4 f1d3 b8c6 b1c3 e4c3 d2c3 c8d7 d3b5 e7e6 b5c6 a7a5 c6d7 e8d7 a2a3 h7h5 e1f1 d5d4 d1c1 d8b6 f1e1 f7f5 f3e5 d7d6 e5c4 d6c7 c1g5 b6b3 c2b3 c7c6 e1e2 g7g6 c4e5 c6b6 a1d1 f8g7 e5c4 b6b5 g5e7 a8c8 e7b7'
	},
	pirc: {
		human: 'white',
		moves:
			'b1c3 g7g6 d2d4 f8g7 e2e4 d7d6 f2f4 g8f6 g1f3 d6d5 f1d3 a7a6 e4e5 b8c6 e5f6 g7f6 c1e3 f6d4 f3d4 c6a5 c3a4 b7b5 d4e2 a5b3 a2b3 c8g4 h2h4 e7e5 e3f2 d8b8 b3b4 e8e7 f4e5 f7f5 e1g1 b5a4 h4h5 b8f8 f2c5 e7f7 h5g6 f7g7 c5f8 a8f8 d1e1 a4a3 a1a3 g4e2 d3e2 g7h6'
	}
};

/** Classes a pause may rest on, and the classes the coach must pause for. */
const WORTH_A_PAUSE: ReadonlySet<MoveClass> = new Set(['mistake', 'blunder', 'miss']);
const NEEDS_A_PAUSE: ReadonlySet<MoveClass> = new Set(['blunder', 'miss']);
const CLASSES: readonly MoveClass[] = [
	'brilliant',
	'great',
	'best',
	'excellent',
	'good',
	'book',
	'forced',
	'inaccuracy',
	'mistake',
	'blunder',
	'miss'
];

const { values: args } = parseArgs({
	options: {
		games: { type: 'string' },
		think: { type: 'string', default: '1500' },
		reference: { type: 'string', default: '20' },
		jobs: { type: 'string', default: '4' },
		verbose: { type: 'boolean', default: false }
	}
});
const THINK_MS = Number(args.think);
const REFERENCE_DEPTH = Number(args.reference);
const names = args.games?.split(',') ?? Object.keys(GAMES);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test: () => boolean, what: string, ms = 60_000) {
	for (const end = Date.now() + ms; !test(); await sleep(10))
		if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
}

const scoreText = (s: Score) =>
	s.kind === 'cp'
		? `${s.cp >= 0 ? '+' : ''}${s.cp}`
		: `#${s.winner === 'white' ? '' : '-'}${s.moves}`;
const linesText = (fen: Fen, lines: readonly EngineLine[]) =>
	lines.map((l) => `${sanOf(fen, l.pv[0]!)} ${scoreText(l.score)}/d${l.depth}`).join(', ');
const evalText = (e: Evaluation | undefined) =>
	e ? `d${e.depth} ${scoreText(e.score)} [${linesText(e.fen, e.lines)}]` : 'none';

/** One search the session's analysis engine ran: what it asked for and what it got. */
interface SearchLog {
	readonly fen: Fen;
	readonly depth: number;
	readonly reached: number | null;
	readonly aborted: boolean;
}

/**
 * The engine handed to the session. Searches to the analysis depth or deeper are the analysis
 * loop's and go to Stockfish, logged; every other search is the bot's and answers with the
 * scripted move.
 */
function routedEngine(reply: (fen: Fen) => Uci, log: SearchLog[]): Engine {
	let real: Promise<Engine> | undefined;
	return {
		async search(request: SearchRequest, options = {}) {
			const { fen, limit } = request;
			if (limit.kind !== 'depth' || limit.depth < ANALYSIS_DEPTH) {
				const score: Score = { kind: 'cp', cp: 0 };
				return { fen, depth: 1, score, lines: [{ score, pv: [reply(fen)], depth: 1 }] };
			}
			real ??= createNodeEngine().then(async (engine) => (await engine.newGame(), engine));
			const engine = await real;
			try {
				const result = await engine.search(request, options);
				const aborted = !!options.signal?.aborted;
				log.push({ fen, depth: limit.depth, reached: result.depth, aborted });
				return result;
			} catch (error) {
				log.push({ fen, depth: limit.depth, reached: null, aborted: !!options.signal?.aborted });
				throw error;
			}
		},
		newGame: async () => undefined,
		dispose: () => void real?.then((engine) => engine.dispose())
	};
}

interface Verdict {
	readonly game: string;
	readonly index: number;
	readonly san: string;
	readonly live: MoveJudgement | undefined;
	readonly paused: boolean;
	readonly before: Evaluation | undefined;
	readonly after: Evaluation | undefined;
	readonly reference: MoveJudgement;
	readonly referenceBefore: Evaluation;
	readonly referenceAfter: Evaluation;
}

const book = await loadOpeningBook();

const judge = (
	fens: readonly Fen[],
	moves: readonly Uci[],
	i: number,
	before: Evaluation,
	after: Evaluation
) =>
	judgeMove({
		fenBefore: fens[i]!,
		uci: moves[i]!,
		before,
		after,
		book: book.isBook(fens[i + 1]!),
		previous: moves[i - 1]
	});

/** Plays the game in a session; returns, per human move index, the verdict and its inputs. */
async function playLive({ human, moves }: { human: Color; moves: readonly Uci[] }, id: string) {
	const fens = replay(START_FEN, moves);
	const byFen = new Map(fens.map((fen, i) => [fen, moves[i]] as const));
	const log: SearchLog[] = [];
	// Past the end of the script the bot's move no longer matters.
	const reply = (fen: Fen) => byFen.get(fen) ?? legalMoves(fen)[0]!;
	const bot = { kind: 'bot', botId: 'bram' as BotId, name: 'Bram', rating: 1000 } as const;
	const you = { kind: 'human', name: 'You' } as const;
	const record: GameRecord = {
		id: `check-${id}` as GameId,
		createdAt: Date.now(),
		updatedAt: Date.now(),
		deleted: false,
		white: human === 'white' ? you : bot,
		black: human === 'black' ? you : bot,
		startFen: START_FEN,
		moves: [],
		clocks: [],
		timeControl: null,
		assists: DEFAULT_ASSISTS,
		takebacks: 0,
		hints: 0,
		result: null
	};
	const live = new Map();
	const session = new GameSession(record, {
		save: () => undefined,
		startEngine: async () => routedEngine(reply, log),
		book: async () => book,
		// Above every chance of a random, hopeful or mate-blind bot move: it plays the reply.
		random: () => 0.5,
		sound: () => undefined,
		live: {
			get: (key) => live.get(key),
			set: (key, state) => void live.set(key, state),
			clear: (key) => void live.delete(key)
		}
	});
	session.start();
	const first = human === 'white' ? 0 : 1;
	const paused = new Set<number>();
	try {
		for (let i = first; i < moves.length; i += 2) {
			const turn = () => session.phase.kind === 'human' || session.phase.kind === 'over';
			await until(turn, 'the human turn');
			if (session.phase.kind === 'over') break;
			if (session.record.moves.join() !== moves.slice(0, i).join())
				throw new Error(`${id}: the bot left the script before ply ${i}`);
			await sleep(THINK_MS);
			if (!session.move(moves[i]!)) throw new Error(`${id}: move ${moves[i]} refused`);
			await until(() => session.phase.kind !== 'bot', 'the bot');
			if (session.phase.kind === 'coach') {
				paused.add(i);
				session.continue();
			}
		}
		// Let the analysis of the last move settle, as it would while the human thinks.
		await sleep(THINK_MS);
	} finally {
		session.dispose();
	}
	return { fens, log, paused, judgements: session.judgements, evaluations: session.evaluations };
}

/** Depth-`REFERENCE_DEPTH` evaluations of `fens`, spread over `jobs` engines. */
async function referenceEvaluations(fens: readonly Fen[], jobs: number) {
	const out = new Map<Fen, Evaluation>();
	const queue = [...new Set(fens)];
	await Promise.all(
		Array.from({ length: jobs }, async () => {
			const engine = await createNodeEngine({ hashMb: 64 });
			for (let fen = queue.shift(); fen; fen = queue.shift()) {
				const limit = { kind: 'depth', depth: REFERENCE_DEPTH } as const;
				out.set(fen, await engine.search({ fen, limit, multiPv: 2 }));
			}
			engine.dispose();
		})
	);
	return out;
}

const all: Verdict[] = [];
const logs: SearchLog[] = [];
for (const name of names) {
	const game = GAMES[name]!;
	const moves = game.moves.split(' ') as Uci[];
	const started = Date.now();
	const { fens, log, paused, judgements, evaluations } = await playLive({ ...game, moves }, name);
	logs.push(...log);
	const indexes = moves.map((_, i) => i).filter((i) => (i % 2 === 0) === (game.human === 'white'));
	const reference = await referenceEvaluations(
		indexes.flatMap((i) => [fens[i]!, fens[i + 1]!]),
		Number(args.jobs)
	);
	console.log(
		`\n## ${name}, human ${game.human} (${((Date.now() - started) / 1000).toFixed(0)} s)`
	);
	for (const i of indexes) {
		const referenceBefore = reference.get(fens[i]!)!;
		const referenceAfter = reference.get(fens[i + 1]!)!;
		const v: Verdict = {
			game: name,
			index: i,
			san: `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}${sanOf(fens[i]!, moves[i]!)}`,
			live: judgements.get(i),
			paused: paused.has(i),
			before: evaluations.get(fens[i]!),
			after: evaluations.get(fens[i + 1]!),
			reference: judge(fens, moves, i, referenceBefore, referenceAfter),
			referenceBefore,
			referenceAfter
		};
		all.push(v);
		const differ = v.live && v.live.class !== v.reference.class;
		console.log(
			[
				v.san.padEnd(12),
				`live ${(v.live?.class ?? 'unjudged').padEnd(10)} loss ${(v.live?.loss ?? NaN).toFixed(3)}`,
				v.paused ? ' PAUSED' : '       ',
				`  ref ${v.reference.class.padEnd(10)} loss ${v.reference.loss.toFixed(3)}`,
				differ ? ' *' : ''
			].join('')
		);
		if (args.verbose || v.paused || differ) {
			console.log(`    before     ${evalText(v.before)}`);
			console.log(`    after      ${evalText(v.after)}`);
			console.log(`    ref before ${evalText(v.referenceBefore)}`);
			console.log(`    ref after  ${evalText(v.referenceAfter)}`);
		}
	}
}

const short = logs.filter((l) => l.reached === null || l.reached < l.depth);
const aborted = logs.filter((l) => l.aborted).length;
console.log(
	`\nanalysis searches: ${logs.length}, aborted: ${aborted}, short of their depth: ${short.length}`
);
for (const l of short)
	console.log(`  asked d${l.depth}, got d${l.reached ?? '-'}, aborted ${l.aborted}: ${l.fen}`);

const judged = all.filter((v) => v.live);
const pauses = all.filter((v) => v.paused);
console.log(
	`\nhuman moves: ${all.length}, judged live: ${judged.length}, paused: ${pauses.length}`
);
console.log('\nlive class   moves  agree  reference class when different');
for (const cls of CLASSES) {
	const rows = judged.filter((v) => v.live!.class === cls);
	if (!rows.length) continue;
	const agree = rows.filter((v) => v.reference.class === cls).length;
	const differ = new Map<MoveClass, number>();
	for (const v of rows)
		if (v.reference.class !== cls)
			differ.set(v.reference.class, (differ.get(v.reference.class) ?? 0) + 1);
	const rest = [...differ].map(([c, n]) => `${c} ${n}`).join(', ');
	console.log(
		`${cls.padEnd(11)} ${String(rows.length).padStart(6)} ${String(agree).padStart(6)}  ${rest}`
	);
}

const list = (title: string, rows: readonly Verdict[]) => {
	console.log(`\n${title}: ${rows.length}`);
	for (const v of rows)
		console.log(`  ${v.game} ${v.san}: live ${v.live?.class}, ref ${v.reference.class}`);
};
const wrongPauses = pauses.filter((v) => !WORTH_A_PAUSE.has(v.reference.class));
const missed = judged.filter((v) => !v.paused && NEEDS_A_PAUSE.has(v.reference.class));
const brilliant = all.filter(
	(v) => v.live?.class === 'brilliant' || v.reference.class === 'brilliant'
);
const wrongBrilliant = all.filter(
	(v) => v.live?.class === 'brilliant' && v.reference.class !== 'brilliant'
);
list('pauses the reference calls no mistake, blunder or miss', wrongPauses);
list('reference blunders and misses played without a pause', missed);
list('brilliant, live or reference', brilliant);
process.exit(wrongPauses.length || wrongBrilliant.length ? 1 : 0);
