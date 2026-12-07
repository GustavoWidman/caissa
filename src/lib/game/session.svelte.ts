import { tick } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import type { ReviewAhead } from '#lib/analysis/ahead.ts';
import type { FlourishTiming } from '#lib/board/flourishes/index.ts';
import { enqueue, takeTurn, type Premoves } from '#lib/board/premoves.ts';
import { botById, chooseMove, speechFor, type Bot } from '#lib/bots/index.ts';
import { styleOf } from '#lib/bots/styles.ts';
import type { Maia } from '#lib/maia/index.ts';
import type { OpeningBook } from '#lib/chess/openings.ts';
import { legalMoves, outcomeOf, positionOf, replay, turnOf } from '#lib/chess/position.ts';
import type { Color, Evaluation, Fen, GameResult, Uci } from '#lib/chess/types.ts';
import { explainMove, hintFor, type CoachNote } from '#lib/coach/index.ts';
import { createAnalyser, type Analyser, type Engine } from '#lib/engine/index.ts';
import { judgeMove, type MoveClass, type MoveJudgement } from '#lib/review/index.ts';
import { soundForMove, type SoundKind } from '#lib/sound/index.ts';
import type { AssistKey, Assists, GameId, GameRecord } from '#lib/store/index.ts';
import { transition, type GameEvent, type Phase } from './phase.ts';

export const ANALYSIS_DEPTH = 12;
/** The longest the bot's move waits for the coach's verdict on the move before it. */
export const COACH_HOLD_MS = 1500;
/** The bot's reply waits for a flourish only while its clock keeps at least this much. */
export const FLOURISH_RESERVE_MS = 10_000;
/** Room for the board to start a flourish a little after the session reckons it does. */
const FLOURISH_SLACK_MS = 150;
/** A bot takes a draw only after this many plies, in a position within this many centipawns. */
export const DRAW_MIN_PLIES = 40;
export const DRAW_LEVEL_CP = 50;
const PAUSING: ReadonlySet<MoveClass> = new Set(['blunder', 'miss']);
const NOTED: ReadonlySet<MoveClass> = new Set([
	'brilliant',
	'great',
	'best',
	'inaccuracy',
	'mistake'
]);

/**
 * The clock of the turn in progress. Elapsed time runs from `startedAt` until `stoppedAt`, and
 * resuming moves `startedAt` forward by the time it stood still.
 */
export interface TurnClock {
	readonly startedAt: number;
	readonly stoppedAt: number | null;
}

/** What a reload needs beyond the record to resume a game exactly. */
export interface LiveState {
	/** The number of moves the state belongs to. */
	readonly plies: number;
	readonly turn: TurnClock;
	readonly coach: Extract<Phase, { kind: 'coach' }> | null;
	/** Move indexes the coach has spoken about, so it never repeats itself. */
	readonly coached: readonly number[];
}

export interface LiveStore {
	get(id: string): LiveState | undefined;
	set(id: string, state: LiveState): void;
	clear(id: string): void;
}

/** A move made on this device in a game against a remote player, as the network needs it. */
export interface PlayedMove {
	/** Moves on the board before this one. */
	readonly ply: number;
	readonly uci: Uci;
	/** The mover's time left after the move, increment included; null without a clock. */
	readonly clockMs: number | null;
	readonly thinkMs: number;
}

/** What a game against a remote player tells the code that talks to the network. */
export interface RemoteHooks {
	/** A move made on this device, premoves included. */
	moved(move: PlayedMove): void;
	/** This device's player ran out of time. */
	flagged(): void;
}

/** A game against a remote player as the code that talks to the network keeps it. */
export interface GameCopy {
	readonly moves: readonly Uci[];
	readonly clocks: readonly number[];
	readonly takebacks: number;
	readonly result: GameResult | null;
}

export interface SessionDeps {
	/** Receives a plain copy of the record after every change. */
	readonly save: (game: GameRecord) => unknown;
	readonly startEngine: () => Promise<Engine>;
	/** Starts Maia, for a bot that plays with it. Without it such a bot plays from the engine. */
	readonly startMaia?: () => Promise<Maia>;
	readonly book: () => Promise<OpeningBook>;
	/** Uniform in [0, 1), for the bot's choices. */
	readonly random: () => number;
	readonly sound: (kind: SoundKind) => void;
	readonly live: LiveStore;
	/** Present in a game against a remote player. */
	readonly remote?: RemoteHooks;
	/**
	 * When the board's flourish for a move of this class runs, or null when none plays. The
	 * bot's reply waits for one on the player's move. Without it, nothing waits.
	 */
	readonly flourish?: (moveClass: MoveClass) => FlourishTiming | null;
	/**
	 * Starts the review's analysis of a game against a bot, which runs while the player thinks on
	 * `engine`, the bot's own, once the bot has started it.
	 */
	readonly reviewAhead?: (gameId: GameId, engine: () => Promise<Engine> | undefined) => ReviewAhead;
}

/** A coach message that does not stop the game. */
export interface CoachMessage {
	readonly note: CoachNote;
	readonly moveClass: MoveClass | null;
	/** The number of moves on the board the note's arrows belong to. */
	readonly plies: number;
}

export interface Hint {
	readonly fen: Fen;
	readonly level: 1 | 2 | 3;
	readonly note: CoachNote;
}

const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');

/**
 * How long the bot's reply waits at `now` for a flourish that ends at `endsAt`: until it ends,
 * but never into the last `FLOURISH_RESERVE_MS` of the bot's clock. `clockMs` is the bot's time
 * left, null in an untimed game.
 */
export function flourishHoldMs(endsAt: number, now: number, clockMs: number | null): number {
	const room = clockMs === null ? Infinity : clockMs - FLOURISH_RESERVE_MS;
	return Math.max(0, Math.min(endsAt - now, room));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		const timer = setTimeout(resolve, Math.max(0, ms));
		signal?.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
	});
}

export class GameSession {
	record: GameRecord = $state()!;
	phase: Phase = $state()!;
	/** The ply on screen when looking back; null follows the game. */
	viewing = $state<number | null>(null);
	/** The assists switched on right now. The record keeps every one that was ever on. */
	active: Assists = $state()!;
	turn: TurnClock = $state()!;
	/** Evaluations at `ANALYSIS_DEPTH` with two lines. */
	readonly evaluations = new SvelteMap<Fen, Evaluation>();
	/** By move index: 0 is the first move. */
	readonly judgements = new SvelteMap<number, MoveJudgement>();
	coachNote = $state<CoachMessage | null>(null);
	hint = $state<Hint | null>(null);
	hintPending = $state(false);
	speech = $state<string | null>(null);
	notice = $state<string | null>(null);
	/**
	 * What went wrong with Maia, for a bot that plays with it: it failed to load or to answer, and
	 * the bot plays from the engine until Maia answers again. Null while Maia is well.
	 */
	maiaError = $state<string | null>(null);
	/** Moves queued for the human's next turns while the bot is to move. */
	premoves = $state.raw<Premoves>([]);

	readonly fens: Fen[] = $derived(replay(this.record.startFen, this.record.moves));
	readonly liveFen: Fen = $derived(this.fens.at(-1)!);
	readonly ply: number = $derived(this.viewing ?? this.record.moves.length);
	readonly fen: Fen = $derived(this.fens[this.ply] ?? this.liveFen);
	readonly bot: Bot | undefined;
	readonly botColor: Color | null;
	/** The colour of a friend playing from their own device, whose moves arrive by `receive`. */
	readonly remoteColor: Color | null;
	/** The colour played by hand: both in a game between two people. */
	readonly humanColor: Color | 'both';

	readonly #deps: SessionDeps;
	#botEngine: Promise<Engine> | undefined;
	#maia: Promise<Maia> | undefined;
	/** Whether Maia has had its one fresh start after failing. */
	#maiaRestarted = false;
	#analysisEngine: Promise<Engine> | undefined;
	#analyser: Promise<Analyser> | undefined;
	#ahead: ReviewAhead | undefined;
	#book: OpeningBook | undefined;
	#botRun: AbortController | undefined;
	#held: Uci | null = null;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#analysing = false;
	/** The position under analysis, dropped once the game no longer needs it. */
	#analysis: { readonly fen: Fen; readonly controller: AbortController } | undefined;
	#disposed = false;
	readonly #urgent = new Set<Fen>();
	readonly #coached = new Set<number>();
	/** When the last move was played, which the board's piece slide runs from. */
	#movedAt = -Infinity;
	/** The player's move the board is celebrating, and when its flourish ends. */
	#flourish: { readonly index: number; readonly endsAt: number } | null = null;
	/** The ply of the position on which the bot last spoke, so it keeps its lines spaced out. */
	#spokeAt: number | null = null;
	#waiters: { test: () => boolean; resolve: () => void }[] = [];

	constructor(record: GameRecord, deps: SessionDeps) {
		this.#deps = deps;
		this.record = record;
		this.active = record.assists;
		const botPlayer = [record.white, record.black].find((p) => p.kind === 'bot');
		this.bot = botPlayer?.kind === 'bot' ? botById(botPlayer.botId) : undefined;
		this.botColor = !this.bot ? null : record.white.kind === 'bot' ? 'white' : 'black';
		this.remoteColor =
			record.white.kind === 'friend' ? 'white' : record.black.kind === 'friend' ? 'black' : null;
		const opponent = this.botColor ?? this.remoteColor;
		this.humanColor = opponent ? other(opponent) : 'both';

		const plies = record.moves.length;
		const live = deps.live.get(record.id);
		const saved = live?.plies === plies && !record.result ? live : undefined;
		// A finished game's clocks stand still at what the moves left.
		this.turn = saved?.turn ?? {
			startedAt: record.updatedAt,
			stoppedAt: record.result ? record.updatedAt : null
		};
		for (const index of saved?.coached ?? []) this.#coached.add(index);
		if (record.result) this.phase = { kind: 'over', result: record.result };
		else if (saved?.coach) this.phase = saved.coach;
		else
			this.phase = this.#isBotTurn()
				? { kind: 'bot' }
				: this.#isRemoteTurn()
					? { kind: 'remote' }
					: { kind: 'human' };
	}

	/** Starts the effects: the bot's move if it is its turn, analysis and the clock. */
	start(): void {
		void this.#deps.book().then((book) => {
			this.#book = book;
			this.#judge();
		});
		if (this.phase.kind === 'over') return void this.#kick();
		if (this.vsBot) this.#ahead = this.#deps.reviewAhead?.(this.record.id, () => this.#botEngine);
		if (this.record.moves.length === 0) {
			this.#deps.sound('start');
			if (this.bot) this.speech = this.bot.lines.greet;
		}
		if (this.phase.kind === 'bot') void this.#runBot();
		this.#commit();
	}

	dispose(): void {
		this.#disposed = true;
		this.#botRun?.abort();
		clearTimeout(this.#timer);
		this.#ahead?.dispose();
		void this.#botEngine?.then((e) => e.dispose());
		void this.#maia?.then((m) => m.dispose()).catch(() => undefined);
		void this.#analyser?.then((a) => a.dispose());
		void this.#analysisEngine?.then((e) => e.dispose());
		for (const w of this.#waiters) w.resolve();
		this.#waiters = [];
	}

	get maiaDown(): boolean {
		return this.maiaError !== null;
	}

	get vsBot(): boolean {
		return this.botColor !== null;
	}

	get vsRemote(): boolean {
		return this.remoteColor !== null;
	}

	/** The bot's or the remote player's name; null between two people on this device. */
	get opponentName(): string | null {
		const color = this.botColor ?? this.remoteColor;
		return color ? this.record[color].name : null;
	}

	/** Whether every assist stayed off, so the game counts toward the rating. */
	get rated(): boolean {
		return this.vsBot && Object.values(this.record.assists).every((on) => !on);
	}

	get isLive(): boolean {
		return this.viewing === null;
	}

	/** The colour that may move on the board right now, or null. */
	get movable(): Color | 'both' | null {
		if (!this.isLive || this.phase.kind === 'over' || this.phase.kind === 'coach') return null;
		return this.humanColor;
	}

	moverAt(index: number): Color {
		const first = turnOf(this.record.startFen);
		return index % 2 === 0 ? first : other(first);
	}

	get clockRunning(): boolean {
		return (
			this.record.timeControl !== null &&
			this.record.moves.length >= 2 &&
			(this.phase.kind === 'human' || this.phase.kind === 'bot' || this.phase.kind === 'remote') &&
			this.turn.stoppedAt === null
		);
	}

	/** Remaining time for `color` at time `at`, or null in an untimed game. */
	clockMs(color: Color, at: number = Date.now()): number | null {
		const left = this.remainingMs(color, at);
		return left === null ? null : Math.max(0, left);
	}

	/** Like `clockMs`, but below zero once the time has run out: how far past it the turn is. */
	remainingMs(color: Color, at: number = Date.now()): number | null {
		const tc = this.record.timeControl;
		if (!tc) return null;
		const base = this.#banked(color);
		const counting = color === turnOf(this.liveFen) && this.record.moves.length >= 2;
		return counting ? base - this.#elapsed(at) : base;
	}

	#banked(color: Color, moves = this.record.moves.length): number {
		for (let i = moves - 1; i >= 0; i--)
			if (this.moverAt(i) === color) return this.record.clocks[i] ?? 0;
		return this.record.timeControl?.initialMs ?? 0;
	}

	#elapsed(at = Date.now()): number {
		return Math.max(0, (this.turn.stoppedAt ?? at) - this.turn.startedAt);
	}

	#stopClock() {
		if (this.turn.stoppedAt === null) this.turn = { ...this.turn, stoppedAt: Date.now() };
	}

	#resumeClock() {
		const { startedAt, stoppedAt } = this.turn;
		if (stoppedAt !== null)
			this.turn = { startedAt: startedAt + Date.now() - stoppedAt, stoppedAt: null };
	}

	/**
	 * Watches the clock of the side to move on this device. A remote player's clock is theirs to
	 * report; when it runs out here, the player may claim the game instead.
	 */
	#scheduleFlag() {
		clearTimeout(this.#timer);
		if (!this.clockRunning || this.#isRemoteTurn()) return;
		const left = this.clockMs(turnOf(this.liveFen)) ?? Infinity;
		this.#timer = setTimeout(() => this.#checkFlag(), left + 1);
	}

	#checkFlag() {
		const color = turnOf(this.liveFen);
		if (!this.clockRunning || this.#isRemoteTurn()) return;
		if ((this.clockMs(color) ?? 1) > 0) return this.#scheduleFlag();
		const opponentCanWin = !positionOf(this.liveFen).hasInsufficientMaterial(other(color));
		this.#dispatch({ type: 'timeout', color, opponentCanWin });
		this.#commit();
		this.#deps.remote?.flagged();
	}

	#isBotTurn(): boolean {
		return this.botColor !== null && turnOf(this.liveFen) === this.botColor;
	}

	#isRemoteTurn(): boolean {
		return this.remoteColor !== null && turnOf(this.liveFen) === this.remoteColor;
	}

	/** Plays a move by hand. Ignored when it is not a human's turn or the move is illegal. */
	move(uci: Uci): boolean {
		if (this.phase.kind !== 'human' || !this.isLive || this.#isBotTurn() || this.#isRemoteTurn())
			return false;
		if (!legalMoves(this.liveFen).includes(uci)) return false;
		this.speech = null;
		this.coachNote = null;
		this.notice = null;
		const ply = this.record.moves.length;
		const thinkMs = this.#elapsed();
		this.#play(uci, thinkMs);
		this.#deps.remote?.moved({
			ply,
			uci,
			clockMs: this.record.timeControl ? this.record.clocks[ply]! : null,
			thinkMs
		});
		const next = this.#dispatch({
			type: 'humanMoved',
			outcome: outcomeOf(this.fens),
			reply: this.vsBot ? 'bot' : this.vsRemote ? 'remote' : null
		});
		if (next.kind === 'bot') void this.#runBot();
		this.#commit();
		return true;
	}

	/**
	 * Queues a move for the human's next turn while the bot thinks. Ignored outside the bot's
	 * turn, while looking back, and when it is no premove.
	 */
	premove(uci: Uci): boolean {
		const waiting = this.phase.kind === 'bot' || this.phase.kind === 'remote';
		if (!waiting || !this.isLive || this.humanColor === 'both') return false;
		const next = enqueue(this.liveFen, this.humanColor, this.premoves, uci);
		if (next === this.premoves) return false;
		this.premoves = next;
		this.#deps.sound('premove');
		return true;
	}

	cancelPremoves(): void {
		this.premoves = [];
	}

	/**
	 * Plays the first premove once the bot's move has landed. An illegal one drops the queue.
	 * The wait lets the board show the bot's move before the premove that answers it.
	 */
	async #playPremove() {
		const plies = this.record.moves.length;
		await tick();
		if (this.#disposed || this.record.moves.length !== plies || !this.premoves.length) return;
		const turn = takeTurn(this.liveFen, this.premoves);
		this.premoves = [];
		if (!turn) return this.#deps.sound('illegal');
		if (this.move(turn.uci)) this.premoves = turn.rest;
	}

	/** `clock`, when given, is the mover's time left after the move, as the game's log has it. */
	#play(uci: Uci, spent: number, clock?: number) {
		const fenBefore = this.liveFen;
		const index = this.record.moves.length;
		const tc = this.record.timeControl;
		const banked = this.#banked(this.moverAt(index));
		const after =
			clock ?? (index < 2 ? banked : Math.max(0, banked - spent) + (tc?.incrementMs ?? 0));
		const clocks = tc ? [...this.record.clocks, after] : this.record.clocks;
		this.record = {
			...this.record,
			moves: [...this.record.moves, uci],
			clocks,
			updatedAt: Date.now()
		};
		this.turn = { startedAt: Date.now(), stoppedAt: null };
		this.#movedAt = Date.now();
		this.#flourish = null;
		this.hint = null;
		this.viewing = null;
		this.#deps.sound(soundForMove(fenBefore, uci));
	}

	async #runBot() {
		const bot = this.bot;
		if (!bot || this.#botRun) return;
		const run = new AbortController();
		this.#botRun = run;
		const { signal } = run;
		const fen = this.liveFen;
		const humanIndex = this.record.moves.length - 1;
		// The review analysing ahead on the bot's engine lets it go.
		this.#ahead?.update(this.fens, false);
		try {
			const started = Date.now();
			const engine = this.#botsEngine();
			const maia = styleOf(bot.id).maia ? this.#startMaia() : undefined;
			let uci: Uci;
			let delayMs = 0;
			try {
				const choice = await chooseMove({
					bot,
					fen,
					history: this.record.moves,
					positions: this.fens,
					maia: await maia?.then(
						(m) => this.#heard(m),
						(error) => {
							console.error(error);
							this.#maiaFailed(error);
							return undefined;
						}
					),
					onMaiaError: (error) => this.#maiaFailed(error),
					engine: await engine,
					random: this.#deps.random,
					clockMs: this.clockMs(this.botColor!),
					signal
				});
				uci = choice.uci;
				delayMs = choice.delayMs;
			} catch (error) {
				if (signal.aborted) return;
				console.error(error);
				const moves = legalMoves(fen);
				uci = moves[Math.floor(this.#deps.random() * moves.length)]!;
			}
			await sleep(started + delayMs - Date.now(), signal);
			if (signal.aborted) return;
			// The board celebrating the player's move holds the reply, on the bot's clock.
			await sleep(this.#flourishHold(humanIndex), signal);
			if (signal.aborted) return;
			this.#held = uci;
			this.#stopClock();
			if (this.#coachWatching(humanIndex)) {
				await Promise.race([
					this.#until(() => this.judgements.has(humanIndex)),
					sleep(COACH_HOLD_MS, signal)
				]);
				// A verdict in time for the reply can start a flourish, waited for the same way.
				const hold = this.phase.kind === 'bot' ? this.#flourishHold(humanIndex) : 0;
				if (hold > 0 && !signal.aborted) {
					this.#resumeClock();
					await sleep(hold, signal);
				}
			}
			if (signal.aborted) return;
			if (this.phase.kind === 'bot') this.#playHeld();
			else this.#commit();
		} finally {
			if (this.#botRun === run) this.#botRun = undefined;
		}
	}

	/**
	 * Maia for the bot's move. One that failed starts afresh once, in a new worker, on the next
	 * move; one that fails again leaves the bot on the engine for the rest of the game, so a
	 * device that cannot run Maia does not pay for a start every move.
	 */
	#startMaia(): Promise<Maia> | undefined {
		const start = this.#deps.startMaia;
		if (!start) return undefined;
		if (this.maiaDown && !this.#maiaRestarted) {
			this.#maiaRestarted = true;
			void this.#maia?.then((m) => m.dispose()).catch(() => undefined);
			this.#maia = undefined;
		}
		return (this.#maia ??= start());
	}

	/** Maia, telling the session each time it answers. */
	#heard(maia: Maia): Maia {
		return {
			predict: async (...args) => {
				const prediction = await maia.predict(...args);
				this.maiaError = null;
				return prediction;
			},
			dispose: () => maia.dispose()
		};
	}

	#maiaFailed(error: unknown) {
		this.maiaError = error instanceof Error ? error.message : String(error);
	}

	#botsEngine(): Promise<Engine> {
		return (this.#botEngine ??= this.#deps.startEngine().then(async (engine) => {
			await engine.newGame();
			return engine;
		}));
	}

	/** How long the bot's reply waits for the board's flourish on the move at `index`. */
	#flourishHold(index: number): number {
		const flourish = this.#flourish;
		if (flourish?.index !== index) return 0;
		return flourishHoldMs(flourish.endsAt, Date.now(), this.clockMs(this.botColor!));
	}

	/**
	 * Notes when the board's flourish for a move just judged ends, when it plays: the player's
	 * latest move, on show, with move badges on, before the bot has replied.
	 */
	#celebrate(index: number, moveClass: MoveClass) {
		const latest = index === this.record.moves.length - 1;
		if (!latest || !this.vsBot || this.moverAt(index) !== this.humanColor) return;
		if (this.phase.kind !== 'bot' || !this.isLive || !this.active.annotations) return;
		const timing = this.#deps.flourish?.(moveClass);
		if (!timing) return;
		const startsAt = Math.max(Date.now(), this.#movedAt + timing.slideMs);
		this.#flourish = { index, endsAt: startsAt + timing.durationMs + FLOURISH_SLACK_MS };
	}

	#playHeld() {
		const uci = this.#held;
		if (!uci || this.phase.kind !== 'bot') return;
		this.#held = null;
		this.#play(uci, this.#elapsed());
		this.#dispatch({ type: 'botMoved', outcome: outcomeOf(this.fens) });
		this.#commit();
		if (this.premoves.length) void this.#playPremove();
	}

	#cancelBot() {
		this.#botRun?.abort();
		this.#botRun = undefined;
		this.#held = null;
	}

	#undo(count: number) {
		const keep = this.record.moves.length - count;
		const tc = this.record.timeControl;
		const mover = this.moverAt(keep);
		const after = this.record.clocks[keep];
		const spent =
			tc && keep >= 2 && after !== undefined
				? Math.max(0, this.#banked(mover, keep) + tc.incrementMs - after)
				: 0;
		this.record = {
			...this.record,
			moves: this.record.moves.slice(0, keep),
			clocks: this.record.clocks.slice(0, keep),
			updatedAt: Date.now()
		};
		for (const index of [...this.judgements.keys()])
			if (index >= keep) this.judgements.delete(index);
		for (const index of this.#coached) if (index >= keep) this.#coached.delete(index);
		this.#flourish = null;
		if (this.#spokeAt !== null && this.#spokeAt > keep) this.#spokeAt = keep;
		this.turn = { startedAt: Date.now() - spent, stoppedAt: null };
		this.viewing = null;
		this.coachNote = null;
		this.hint = null;
		this.speech = null;
		this.notice = null;
		this.premoves = [];
	}

	#coachWatching(index: number): boolean {
		return (
			this.active.coach &&
			this.vsBot &&
			index >= 0 &&
			this.moverAt(index) === this.humanColor &&
			!this.judgements.has(index)
		);
	}

	/** Undoes the flagged move. */
	retry(): void {
		if (this.phase.kind !== 'coach') return;
		this.#cancelBot();
		this.#undo(1);
		this.#dispatch({ type: 'retry' });
		this.#commit();
	}

	/** Keeps the flagged move and lets the bot answer. */
	continue(): void {
		if (this.phase.kind !== 'coach') return;
		this.#dispatch({ type: 'continue' });
		if (this.#held) return this.#playHeld();
		this.#resumeClock();
		void this.#runBot();
		this.#commit();
	}

	#react(index: number, judgement: MoveJudgement) {
		if (this.#coached.has(index) || !this.active.coach || !(this.vsBot || this.vsRemote)) return;
		const moves = this.record.moves.length;
		const cls = judgement.class;
		const yours = this.moverAt(index) === this.humanColor;
		const latest = index === moves - 1;
		const answered = yours && index === moves - 2;
		if (!latest && !answered) return;
		this.#coached.add(index);
		const fenBefore = this.fens[index]!;
		const explain = () =>
			explainMove({
				fenBefore,
				uci: this.record.moves[index]!,
				before: this.evaluations.get(fenBefore)!,
				after: this.evaluations.get(this.fens[index + 1]!)!,
				judgement,
				student: this.humanColor as Color
			});
		if (!yours) {
			if (cls === 'blunder' && this.phase.kind === 'human')
				this.coachNote = {
					note: {
						tone: 'praise',
						headline: `${this.opponentName} blundered. Find the punishment.`,
						body: '',
						shapes: []
					},
					moveClass: null,
					plies: index + 1
				};
			return;
		}
		const note = explain();
		if (PAUSING.has(cls) && latest && this.phase.kind === 'bot') {
			this.#stopClock();
			this.#dispatch({
				type: 'coachFlagged',
				note,
				move: this.record.moves[index]!,
				moveClass: cls
			});
			this.#commit();
			return;
		}
		if (PAUSING.has(cls) || NOTED.has(cls))
			this.coachNote = { note, moveClass: cls, plies: index + 1 };
	}

	get canHint(): boolean {
		return (
			this.active.hints &&
			this.phase.kind === 'human' &&
			!this.#isBotTurn() &&
			!this.#isRemoteTurn() &&
			!(this.hint?.fen === this.liveFen && this.hint.level === 3)
		);
	}

	/** Shows the next hint level for the position. */
	async requestHint(): Promise<void> {
		if (!this.canHint || this.hintPending) return;
		const fen = this.liveFen;
		const level = this.hint?.fen === fen ? ((this.hint.level + 1) as 2 | 3) : 1;
		this.record = { ...this.record, hints: this.record.hints + 1, updatedAt: Date.now() };
		this.viewing = null;
		this.hintPending = true;
		this.#commit();
		try {
			const evaluation = await this.#evaluation(fen);
			if (!evaluation || this.liveFen !== fen || this.phase.kind !== 'human') return;
			this.hint = { fen, level, note: hintFor({ fen, evaluation, level }) };
		} finally {
			this.hintPending = false;
		}
	}

	/** How many moves a takeback removes, or 0 when there is nothing to take back. */
	get takebackSize(): number {
		if (!this.active.takebacks) return 0;
		if (this.phase.kind !== 'human' && this.phase.kind !== 'bot' && this.phase.kind !== 'remote')
			return 0;
		const moves = this.record.moves.length;
		if (!this.vsBot && !this.vsRemote) return moves > 0 ? 1 : 0;
		for (let i = moves - 1; i >= 0; i--) if (this.moverAt(i) === this.humanColor) return moves - i;
		return 0;
	}

	/** Undoes your last move and the bot's reply. A takeback against a remote player goes through `follow`. */
	takeback(): void {
		const count = this.takebackSize;
		if (count === 0 || this.vsRemote) return;
		this.#cancelBot();
		this.#undo(count);
		this.record = { ...this.record, takebacks: this.record.takebacks + 1 };
		this.#dispatch({ type: 'takeback' });
		this.#commit();
	}

	/**
	 * Makes a game against a remote player match `copy`: the moves, clocks, takebacks and result
	 * the game's log holds, with whatever this device is still waiting to hear back about on top.
	 * Moves the two share stay as they are; moves past them are taken back or played, and the
	 * clocks become the copy's. A turn that this changes, by playing or taking back moves or by
	 * taking a game up again, counts from `turnStartedAt`, when given. The caller has checked the
	 * copy: this only applies it.
	 */
	follow(copy: GameCopy, turnStartedAt?: number): void {
		if (!this.vsRemote) return;
		const mine = this.record;
		let common = 0;
		while (
			common < mine.moves.length &&
			common < copy.moves.length &&
			mine.moves[common] === copy.moves[common]
		)
			common++;
		const timed = mine.timeControl !== null;
		const sameClocks =
			!timed ||
			(mine.clocks.length === copy.clocks.length &&
				mine.clocks.every((ms, i) => ms === copy.clocks[i]));
		const sameResult =
			mine.result?.winner === copy.result?.winner &&
			mine.result?.termination === copy.result?.termination;
		const sameMoves = common === mine.moves.length && common === copy.moves.length;
		if (sameMoves && sameClocks && sameResult && mine.takebacks === copy.takebacks) return;

		if (common < mine.moves.length) this.#undo(mine.moves.length - common);
		for (let i = common; i < copy.moves.length; i++)
			this.#play(copy.moves[i]!, 0, timed ? copy.clocks[i] : undefined);
		const resumed = mine.result !== null && copy.result === null;
		const changed = common < copy.moves.length || common < mine.moves.length || resumed;
		if (changed && turnStartedAt !== undefined)
			this.turn = { startedAt: Math.min(turnStartedAt, Date.now()), stoppedAt: null };
		this.record = {
			...this.record,
			clocks: timed ? [...copy.clocks] : this.record.clocks,
			takebacks: copy.takebacks,
			updatedAt: Date.now()
		};
		if (!sameMoves) {
			this.viewing = null;
			this.hint = null;
			this.coachNote = null;
		}
		if (copy.result) {
			if (!sameResult || this.phase.kind !== 'over') {
				const over = { kind: 'over', result: { ...copy.result } } as const;
				this.phase = over;
				this.premoves = [];
				this.#finish(over);
			}
		} else {
			if (this.record.result) {
				this.record = { ...this.record, result: null };
				this.#resumeClock();
			}
			this.phase = this.#isRemoteTurn() ? { kind: 'remote' } : { kind: 'human' };
		}
		this.#commit();
		const answered =
			common < copy.moves.length && this.moverAt(copy.moves.length - 1) === this.remoteColor;
		if (answered && this.phase.kind === 'human' && this.premoves.length) void this.#playPremove();
	}

	get canAbort(): boolean {
		return this.phase.kind !== 'over' && this.record.moves.length < 2;
	}

	abort(): void {
		if (!this.canAbort) return;
		this.#dispatch({ type: 'abort' });
		this.#commit();
	}

	resign(): void {
		const color = this.humanColor === 'both' ? turnOf(this.liveFen) : this.humanColor;
		this.#dispatch({ type: 'resign', color });
		this.#commit();
	}

	/**
	 * Offers a draw. Between two people on one device it is agreed at once. A bot accepts only
	 * a level position in a game long enough.
	 */
	async offerDraw(): Promise<boolean> {
		if (this.phase.kind !== 'human' && this.phase.kind !== 'bot') return false;
		// A remote player answers an offer over the network, through the online match.
		if (this.vsRemote) return false;
		const bot = this.bot;
		if (bot) {
			const plies = this.record.moves.length;
			const fen = this.liveFen;
			const evaluation = plies >= DRAW_MIN_PLIES ? await this.#evaluation(fen) : undefined;
			const score = evaluation?.score;
			const level = score?.kind === 'cp' && Math.abs(score.cp) <= DRAW_LEVEL_CP;
			if (!level || this.liveFen !== fen) {
				this.notice = `${bot.name} declines the draw.`;
				return false;
			}
		}
		const next = this.#dispatch({ type: 'drawAgreed' });
		this.#commit();
		return next.kind === 'over';
	}

	#dispatch(event: GameEvent): Phase {
		const next = transition(this.phase, event);
		if (next === this.phase) return next;
		this.phase = next;
		if (next.kind === 'coach' || next.kind === 'over') this.premoves = [];
		if (next.kind === 'over') this.#finish(next);
		return next;
	}

	#finish({ result }: Extract<Phase, { kind: 'over' }>) {
		this.#cancelBot();
		clearTimeout(this.#timer);
		this.#stopClock();
		this.record = { ...this.record, result, updatedAt: Date.now() };
		this.hint = null;
		this.#deps.live.clear(this.record.id);
		this.#deps.sound('end');
		const bot = this.bot;
		if (bot && result.termination !== 'aborted') {
			const { lines } = bot;
			this.speech =
				result.winner === null
					? lines.draw
					: result.winner === this.botColor
						? lines.win
						: lines.lose;
		}
	}

	/** Switches an assist on or off for the rest of the game. A game that used one is never rated. */
	setAssist(key: AssistKey, on: boolean): void {
		this.active = { ...this.active, [key]: on };
		if (on && !this.record.assists[key])
			this.record = {
				...this.record,
				assists: { ...this.record.assists, [key]: true },
				updatedAt: Date.now()
			};
		if (key === 'hints' && !on) this.hint = null;
		if (key === 'coach' && !on) this.coachNote = null;
		this.#commit();
	}

	/** Shows the position after `ply` moves; the last one follows the game again. */
	view(ply: number): void {
		const last = this.record.moves.length;
		const clamped = Math.max(0, Math.min(last, ply));
		this.viewing = clamped === last ? null : clamped;
		if (this.viewing !== null) this.premoves = [];
		this.#kick();
	}

	#commit() {
		if (this.#disposed) return;
		void this.#deps.save($state.snapshot(this.record) as GameRecord);
		if (this.phase.kind !== 'over')
			this.#deps.live.set(this.record.id, {
				plies: this.record.moves.length,
				turn: this.turn,
				coach: this.phase.kind === 'coach' ? $state.snapshot(this.phase) : null,
				coached: [...this.#coached]
			});
		this.#scheduleFlag();
		this.#judge();
		this.#kick();
		this.#ahead?.update(this.fens, this.phase.kind === 'human');
		this.#notify();
	}

	#wanted(): Fen[] {
		const out: Fen[] = [];
		const want = (fen: Fen | undefined) => {
			if (fen && !this.evaluations.has(fen) && !out.includes(fen)) out.push(fen);
		};
		for (const fen of this.#urgent) want(fen);
		const { fens } = this;
		const moves = this.record.moves.length;
		const playing = this.phase.kind !== 'over';
		const coach = this.active.coach && (this.vsBot || this.vsRemote) && playing;
		if (coach && moves > 0 && !this.judgements.has(moves - 1)) {
			want(fens[moves - 1]);
			want(fens[moves]);
		}
		if (this.active.evalBar) want(this.fen);
		if ((coach || this.active.hints) && this.phase.kind === 'human') want(this.liveFen);
		if (this.active.annotations)
			for (let i = moves - 1; i >= 0; i--)
				if (!this.judgements.has(i)) {
					want(fens[i]);
					want(fens[i + 1]);
				}
		return out;
	}

	#kick() {
		if (this.#disposed) return;
		const wanted = this.#wanted();
		if (this.#analysis && !wanted.includes(this.#analysis.fen)) this.#analysis.controller.abort();
		if (!this.#analysing && wanted.length) void this.#analyse();
	}

	async #analyse() {
		this.#analysing = true;
		try {
			this.#analysisEngine ??= this.#deps.startEngine();
			this.#analyser ??= this.#analysisEngine.then(createAnalyser);
			const analyser = await this.#analyser;
			let failed: Fen | undefined;
			for (let fen = this.#wanted()[0]; fen && !this.#disposed; fen = this.#wanted()[0]) {
				const controller = new AbortController();
				this.#analysis = { fen, controller };
				try {
					const evaluation = await analyser.evaluate(fen, {
						depth: ANALYSIS_DEPTH,
						multiPv: 2,
						signal: controller.signal
					});
					if (controller.signal.aborted) continue;
					this.evaluations.set(fen, evaluation);
					this.#judge();
					this.#notify();
				} catch (error) {
					if (controller.signal.aborted) continue;
					if (this.#disposed || failed === fen) break;
					failed = fen;
					console.error(error);
				} finally {
					this.#analysis = undefined;
				}
			}
		} finally {
			this.#analysing = false;
		}
	}

	#judge() {
		const book = this.#book;
		if (!book) return;
		const { fens } = this;
		const { moves } = this.record;
		for (let i = 0; i < moves.length; i++) {
			if (this.judgements.has(i)) continue;
			const before = this.evaluations.get(fens[i]!);
			const after = this.evaluations.get(fens[i + 1]!);
			if (!before || !after) continue;
			const judgement = judgeMove({
				fenBefore: fens[i]!,
				uci: moves[i]!,
				before,
				after,
				book: book.isBook(fens[i + 1]!),
				previous: moves[i - 1]
			});
			this.judgements.set(i, judgement);
			this.#celebrate(i, judgement.class);
			this.#react(i, judgement);
		}
		this.#chat();
		this.#notify();
	}

	/**
	 * Lets the bot react to the latest move: a blunder, a brilliant move, a check, or the game
	 * tipping. It says what the judgements and evaluations so far support, at most once every
	 * QUIET_PLIES plies.
	 */
	#chat() {
		const { bot, botColor } = this;
		if (!bot || botColor === null || this.phase.kind === 'over') return;
		const speech = speechFor(
			{
				bot,
				botColor,
				fens: this.fens,
				judgements: this.judgements,
				evaluations: this.evaluations
			},
			this.#spokeAt
		);
		if (!speech) return;
		this.speech = speech.line;
		this.#spokeAt = this.fens.length - 1;
	}

	async #evaluation(fen: Fen): Promise<Evaluation | undefined> {
		this.#urgent.add(fen);
		this.#kick();
		await this.#until(() => this.evaluations.has(fen));
		this.#urgent.delete(fen);
		return this.evaluations.get(fen);
	}

	#until(test: () => boolean): Promise<void> {
		if (test() || this.#disposed) return Promise.resolve();
		return new Promise((resolve) => this.#waiters.push({ test, resolve }));
	}

	#notify() {
		const ready = this.#waiters.filter((w) => w.test());
		this.#waiters = this.#waiters.filter((w) => !ready.includes(w));
		for (const w of ready) w.resolve();
	}
}
