/**
 * Estimates the bots' strength from headless games and writes docs/calibration.md.
 *
 * Adjacent bots on the ladder play each other from varied book openings, each opening once
 * with each colour. Bots rated 1000 and up also play Stockfish limited with `UCI_Elo` at their
 * listed rating rounded to the hundred, kept within Stockfish's 1320 to 3190, which pins the
 * ladder to its Elo scale. A maximum-likelihood fit over all games gives each bot an estimate.
 *
 *   bun scripts/calibrate.ts [--games 20] [--jobs 6] [--minutes 45] [--pairs pip-juniper,...]
 *                            [--no-anchors] [--reuse run.log --replay otto,zara] [--write]
 *
 * Every game runs in its own process, and a game still running after GAME_LIMIT_MS is dropped.
 * `--reuse` takes the progress log an earlier run wrote to stderr and keeps its games, except
 * those of the bots named in `--replay`, whose matches are played again: a way to retune a few
 * bots without replaying the whole ladder.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { format, resolveConfig } from 'prettier';
import { BANDS, BOTS, PERSONALITY_NAMES, botById, chooseMove } from '#lib/bots/index.ts';
import { loadOpeningBook } from '#lib/chess/openings.ts';
import { START_FEN, outcomeOf, play, replay, turnOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import { createNodeEngine } from '#lib/engine/node.ts';
import { createNodeMaia } from '#lib/maia/node.ts';
import { styleOf } from '#lib/bots/styles.ts';
import type { BotId } from '#lib/bots/roster.ts';
import { mulberry32 } from '#lib/random.ts';

const ROOT = resolve(import.meta.dirname, '..');
const MAX_PLIES = 300;
/** Stockfish's `UCI_Elo` range. */
const ANCHOR_RANGE = [1320, 3190] as const;
const MIN_ANCHORED = 1000;
const GAME_LIMIT_MS = 20 * 60_000;

type Player = string;

interface Job {
	readonly white: Player;
	readonly black: Player;
	readonly opening: readonly Uci[];
	readonly seed: number;
}

interface Game extends Job {
	readonly score: number;
	readonly plies: number;
	readonly ending: string;
	readonly ms: number;
}

const { values: args } = parseArgs({
	options: {
		game: { type: 'string' },
		games: { type: 'string', default: '20' },
		jobs: { type: 'string', default: '6' },
		minutes: { type: 'string', default: '45' },
		pairs: { type: 'string' },
		'no-anchors': { type: 'boolean', default: false },
		reuse: { type: 'string' },
		replay: { type: 'string' },
		write: { type: 'boolean', default: false }
	}
});

/**
 * The depth at which Stockfish's limited strength picks its move. Stockfish maps `UCI_Elo` to a
 * skill level with this cubic and picks among its best lines after depth 1 + level, so searching
 * further only costs time.
 */
function anchorDepth(elo: number): number {
	const e = (elo - ANCHOR_RANGE[0]) / (ANCHOR_RANGE[1] - ANCHOR_RANGE[0]);
	const level = Math.min(19, Math.max(0, ((37.2473 * e - 40.8525) * e + 22.2943) * e - 0.311438));
	return 1 + Math.floor(level);
}

async function playGame(job: Job): Promise<Game> {
	const started = performance.now();
	const random = mulberry32(job.seed);
	const engine = await createNodeEngine();
	const engines: Engine[] = [engine];
	const humans = [job.white, job.black].some(
		(p) => !p.startsWith('sf:') && styleOf(p as BotId).maia
	);
	const maia = humans ? await createNodeMaia() : undefined;
	const movers = new Map<
		Player,
		(fen: Fen, history: readonly Uci[], positions: readonly Fen[]) => Promise<Uci>
	>();
	for (const player of [job.white, job.black]) {
		if (movers.has(player)) continue;
		if (player.startsWith('sf:')) {
			const elo = Number(player.slice(3));
			const anchor = await createNodeEngine({ uci: { UCI_LimitStrength: true, UCI_Elo: elo } });
			engines.push(anchor);
			const depth = anchorDepth(elo);
			movers.set(player, async (fen) => {
				const result = await anchor.search({ fen, limit: { kind: 'depth', depth } });
				return result.lines[0]!.pv[0]!;
			});
		} else {
			const bot = botById(player)!;
			movers.set(player, async (fen, history, positions) => {
				const args = { bot, fen, history, positions, engine, maia, random, clockMs: null };
				return (await chooseMove(args)).uci;
			});
		}
	}

	const history = [...job.opening];
	const fens = replay(START_FEN, history);
	let result = outcomeOf(fens);
	while (!result && history.length < MAX_PLIES) {
		const fen = fens.at(-1)!;
		const mover = movers.get(turnOf(fen) === 'white' ? job.white : job.black)!;
		const uci = await mover(fen, history, fens);
		history.push(uci);
		fens.push(play(fen, uci));
		result = outcomeOf(fens);
	}
	for (const e of engines) e.dispose();
	maia?.dispose();
	return {
		...job,
		score: !result?.winner ? 0.5 : result.winner === 'white' ? 1 : 0,
		plies: history.length,
		ending: result?.termination ?? 'move-limit',
		ms: Math.round(performance.now() - started)
	};
}

async function openings(count: number, random: () => number): Promise<Uci[][]> {
	const book = await loadOpeningBook();
	const engine = await createNodeEngine();
	const seen = new Set<string>();
	const out: Uci[][] = [];
	for (let attempt = 0; out.length < count && attempt < count * 50; attempt++) {
		const length = 4 + Math.floor(random() * 5);
		const line: Uci[] = [];
		let fen = START_FEN;
		while (line.length < length) {
			const next = book.continuations(fen).map((c) => c.uci);
			if (!next.length) break;
			const uci = next[Math.floor(random() * next.length)]!;
			line.push(uci);
			fen = play(fen, uci);
		}
		if (seen.has(fen)) continue;
		seen.add(fen);
		const { score } = await engine.search({ fen, limit: { kind: 'depth', depth: 12 } });
		if (score.kind === 'cp' && Math.abs(score.cp) <= 100) out.push(line);
	}
	engine.dispose();
	return out;
}

function schedule(games: number, opening: readonly Uci[][]): Job[] {
	const pairs: [Player, Player][] = args.pairs
		? args.pairs.split(',').map((p) => p.split('-') as [Player, Player])
		: BOTS.slice(1).map((bot, i) => [BOTS[i]!.id, bot.id]);
	if (!args['no-anchors'] && !args.pairs) {
		for (const bot of BOTS) {
			const rounded = Math.round(bot.rating / 100) * 100;
			const elo = Math.min(ANCHOR_RANGE[1], Math.max(ANCHOR_RANGE[0], rounded));
			if (bot.rating >= MIN_ANCHORED) pairs.push([bot.id, `sf:${elo}`]);
		}
	}
	const anchors = [...new Set(pairs.map(([, b]) => b).filter((b) => b.startsWith('sf:')))];
	// Stockfish against itself only checks the scale, so it plays half as many games.
	const chain = anchors.slice(1, -1).map((anchor, i): [Player, Player] => [anchors[i]!, anchor]);
	const jobs: Job[] = [];
	for (let g = 0; g < games; g++) {
		for (const [a, b] of g % 4 < 2 ? [...pairs, ...chain] : pairs) {
			const line = opening[Math.floor(g / 2) % opening.length]!;
			const [white, black] = g % 2 ? [b, a] : [a, b];
			jobs.push({ white, black, opening: line, seed: 1000 * g + jobs.length });
		}
	}
	return jobs;
}

async function runMatches() {
	const games = Number(args.games);
	const budgetMs = Number(args.minutes) * 60_000;
	const replay = new Set(args.replay?.split(',') ?? []);
	const replayed = (g: { white: Player; black: Player }) =>
		replay.has(g.white) || replay.has(g.black);
	const reused = args.reuse
		? gamesIn(readFileSync(args.reuse, 'utf8')).filter((g) => !replayed(g))
		: [];
	const jobs = schedule(games, await openings(Math.ceil(games / 2), mulberry32(2024))).filter(
		(job) => !args.reuse || replayed(job)
	);
	const results: Game[] = [];
	const running = new Set<ChildProcess>();
	const started = performance.now();
	const worker = async () => {
		while (jobs.length && performance.now() - started < budgetMs) {
			const job = jobs.shift()!;
			const child = spawn(process.execPath, [import.meta.filename, '--game', JSON.stringify(job)], {
				cwd: ROOT,
				stdio: ['ignore', 'pipe', 'inherit']
			});
			running.add(child);
			const limit = setTimeout(() => child.kill(), GAME_LIMIT_MS);
			let text = '';
			child.stdout!.on('data', (chunk) => (text += chunk));
			const code = await new Promise((done) => child.on('close', done));
			clearTimeout(limit);
			running.delete(child);
			if (code !== 0) continue;
			const game = JSON.parse(text) as Game;
			results.push(game);
			const elapsed = ((performance.now() - started) / 60_000).toFixed(1);
			console.error(
				`${elapsed}m ${game.white}-${game.black} ${game.score} ${game.ending} ${game.plies} plies ${game.ms}ms`
			);
		}
	};
	await Promise.all(Array.from({ length: Number(args.jobs) }, worker));

	const minutes = (performance.now() - started) / 60_000;
	const report = reportOf([...reused, ...results], minutes, reused.length);
	console.log(report);
	if (args.write) {
		const path = join(ROOT, 'docs/calibration.md');
		writeFileSync(path, await format(report, { ...(await resolveConfig(path)), filepath: path }));
	}
}

const expected = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

/** The fitted ratings, and each bot's 95% interval from the curvature of the likelihood. */
function fit(results: readonly Game[]): Map<Player, { rating: number; low: number; high: number }> {
	const rating = new Map<Player, number>(BOTS.map((b) => [b.id, b.rating]));
	const anchored = (p: Player) => p.startsWith('sf:');
	const value = (p: Player) => (anchored(p) ? Number(p.slice(3)) : rating.get(p)!);
	for (let step = 0; step < 4000; step++) {
		const gradient = new Map<Player, number>(
			BOTS.map((b) => [b.id, 0.5 - expected(value(b.id), b.rating)])
		);
		for (const g of results) {
			const surprise = g.score - expected(value(g.white), value(g.black));
			if (!anchored(g.white)) gradient.set(g.white, gradient.get(g.white)! + surprise);
			if (!anchored(g.black)) gradient.set(g.black, gradient.get(g.black)! - surprise);
		}
		for (const [p, g] of gradient) rating.set(p, rating.get(p)! + 8 * g);
	}
	const slope = Math.LN10 / 400;
	const information = new Map<Player, number>(
		BOTS.map((b) => {
			const e = expected(value(b.id), b.rating);
			return [b.id, slope * slope * e * (1 - e)];
		})
	);
	for (const g of results) {
		const e = expected(value(g.white), value(g.black));
		for (const p of [g.white, g.black])
			if (!anchored(p)) information.set(p, information.get(p)! + slope * slope * e * (1 - e));
	}
	return new Map(
		BOTS.map((b) => {
			const r = rating.get(b.id)!;
			const half = 1.96 / Math.sqrt(information.get(b.id)!);
			return [b.id, { rating: r, low: r - half, high: r + half }];
		})
	);
}

interface Tally {
	games: number;
	points: number;
}

function gapOf({ games, points }: Tally): number {
	const s = Math.min(1 - 0.5 / games, Math.max(0.5 / games, points / games));
	return -400 * Math.log10(1 / s - 1);
}

function intervalOf(t: Tally): [number, number] {
	const s = t.points / t.games;
	const se = Math.sqrt(Math.max(s * (1 - s), 0.05) / t.games);
	const at = (x: number) => gapOf({ games: t.games, points: x * t.games });
	return [at(s - 1.96 * se), at(s + 1.96 * se)];
}

/** The games in a progress log, as much of them as the log records. */
function gamesIn(log: string): Game[] {
	return log.split('\n').flatMap((line) => {
		const m = line.match(/^\S+m (\S+)-(\S+) ([\d.]+) (\S+) (\d+) plies (\d+)ms$/);
		if (!m) return [];
		const [, white, black, score, ending, plies, ms] = m;
		const game: Game = {
			white: white!,
			black: black!,
			opening: [],
			seed: 0,
			score: Number(score),
			ending: ending!,
			plies: Number(plies),
			ms: Number(ms)
		};
		return [game];
	});
}

function reportOf(results: readonly Game[], minutes: number, reused = 0): string {
	const tallies = new Map<string, Tally & { a: Player; b: Player }>();
	for (const g of results) {
		const [a, b] = [g.white, g.black].sort((x, y) => order(x) - order(y)) as [Player, Player];
		const key = `${a} ${b}`;
		const t = tallies.get(key) ?? { a, b, games: 0, points: 0 };
		t.games++;
		t.points += a === g.white ? g.score : 1 - g.score;
		tallies.set(key, t);
	}
	const fitted = fit(results);
	const name = (p: Player) => (p.startsWith('sf:') ? `Stockfish ${p.slice(3)}` : botById(p)!.name);
	const listed = (p: Player) => (p.startsWith('sf:') ? Number(p.slice(3)) : botById(p)!.rating);
	const round = (x: number) => Math.round(x / 10) * 10;
	const signed = (x: number) => (x >= 0 ? `+${round(x)}` : `${round(x)}`);
	const plies = results.reduce((n, g) => n + g.plies, 0);

	const lines = [
		'# bot calibration',
		'',
		'The ratings on the bots are estimates. They come from games between the bots and against',
		"Stockfish's own strength limit, not from games against people, so treat them as a rough",
		'guide to how a bot plays rather than a measured rating.',
		'',
		'Regenerate this page with:',
		'',
		'```sh',
		'bun scripts/calibrate.ts --write',
		'```',
		'',
		reused
			? `Latest run: ${results.length} games, ${plies} moves, on ${args.jobs} processes. ${reused} of the games were kept from earlier runs, and the matches of every bot retuned since were played again.`
			: `Latest run: ${results.length} games, ${plies} moves, ${minutes.toFixed(0)} minutes on ${args.jobs} processes.`,
		'',
		'## ratings',
		'',
		'The interval is 95%, from the curvature of the likelihood at the estimate, so it ignores',
		'the error in the neighbours a bot is measured against.',
		'',
		'| bot | band | personality | listed | estimated | interval |',
		'| --- | --- | --- | ---: | ---: | --- |',
		...BOTS.map((b) => {
			const f = fitted.get(b.id)!;
			const personality = b.personality ? PERSONALITY_NAMES[b.personality] : 'engine';
			const band = BANDS.find((x) => x.id === b.band)!.label;
			return `| ${b.name} | ${band} | ${personality} | ${b.rating} | ${round(f.rating)} | ${round(f.low)} to ${round(f.high)} |`;
		}),
		'',
		'## matches',
		'',
		'The gap is the first player’s rating minus the second’s, from the match score, with its 95%',
		'interval.',
		'',
		'| match | games | score | measured gap | interval | listed gap |',
		'| --- | ---: | ---: | ---: | --- | ---: |',
		...[...tallies.values()]
			.sort((x, y) => order(x.a) - order(y.a) || order(x.b) - order(y.b))
			.map((t) => {
				const [low, high] = intervalOf(t);
				return `| ${name(t.b)} vs ${name(t.a)} | ${t.games} | ${t.games - t.points} – ${t.points} | ${signed(-gapOf(t))} | ${signed(-high)} to ${signed(-low)} | ${signed(listed(t.b) - listed(t.a))} |`;
			}),
		'',
		'## method',
		'',
		'- Adjacent bots play each other from book openings of four to eight plies, each opening once',
		'  with each colour. Games end by the rules or as a draw after 300 plies.',
		'- Bots rated 1000 and up also play Stockfish 19 lite with `UCI_LimitStrength` and `UCI_Elo`',
		"  set to the bot's rating rounded to the hundred, within Stockfish's 1320 to 3190.",
		'  Stockfish fits that scale to engine rating lists with its full network, and the lite',
		'  network may sit off it. The Stockfish-against-Stockfish matches, with half as many',
		'  games, show how even its steps are here.',
		'- Bots listed from 600 to 2600 play with Maia 3, so their games give Maia the positions',
		'  that came before. Those games run Maia under bun on the same WebAssembly build the',
		'  browser runs.',
		'- The estimates maximise the likelihood of all results with the Stockfish players fixed at',
		'  their Elo, plus one virtual draw per bot against its listed rating.',
		'- Bots below 1000 are tied to the scale only through their neighbours, so their estimates',
		'  carry the most error.',
		''
	];
	return lines.join('\n');
}

function order(p: Player): number {
	return p.startsWith('sf:') ? 10_000 + Number(p.slice(3)) : BOTS.findIndex((b) => b.id === p);
}

if (args.game) {
	console.log(JSON.stringify(await playGame(JSON.parse(args.game) as Job)));
	process.exit(0);
} else {
	await runMatches();
}
