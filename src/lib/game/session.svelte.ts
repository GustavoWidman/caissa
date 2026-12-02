import { tick } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { enqueue, takeTurn, type Premoves } from '#lib/board/premoves.ts';
import { botById, chooseMove, type Bot } from '#lib/bots/index.ts';
import type { OpeningBook } from '#lib/chess/openings.ts';
import { legalMoves, outcomeOf, positionOf, replay, turnOf } from '#lib/chess/position.ts';
import type { Color, Evaluation, Fen, GameResult, Uci } from '#lib/chess/types.ts';
import { explainMove, hintFor, type CoachNote } from '#lib/coach/index.ts';
import { createAnalyser, type Analyser, type Engine } from '#lib/engine/index.ts';
import { judgeMove, type MoveClass, type MoveJudgement } from '#lib/review/index.ts';
import { soundForMove, type SoundKind } from '#lib/sound/index.ts';
import type { AssistKey, Assists, GameRecord } from '#lib/store/index.ts';
import { transition, type GameEvent, type Phase } from './phase.ts';

export const ANALYSIS_DEPTH = 12;
/** The longest the bot's move waits for the coach's verdict on the move before it. */
export const COACH_HOLD_MS = 1500;
/** A bot takes a draw only after this many plies, in a position within this many centipawns. */
export const DRAW_MIN_PLIES = 40;
export const DRAW_LEVEL_CP = 50;
/**
 * How much less of a remote player's turn the player may report than this device saw pass: the
 * network's share, since this device starts their clock when it sends its move and stops it when
 * theirs arrives.
 */
export const REMOTE_LATENCY_MS = 2_000;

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
	/** The game ended, however it ended. */
	ended(): void;
}

/** How a game against a remote player ends when the two sides settle it. */
export type Settlement =
	| { readonly type: 'resign'; readonly color: Color }
	| { readonly type: 'timeout'; readonly color: Color }
	| { readonly type: 'drawAgreed' }
	| { readonly type: 'abort' }
	| { readonly type: 'abandoned'; readonly winner: Color }
	| { readonly type: 'failed' };

/** The other side's copy of the game, as a reconnect brings it. */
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
	readonly book: () => Promise<OpeningBook>;
	/** Uniform in [0, 1), for the bot's choices. */
	readonly random: () => number;
	readonly sound: (kind: SoundKind) => void;
	readonly live: LiveStore;
	/** Present in a game against a remote player. */
	readonly remote?: RemoteHooks;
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
	#analysisEngine: Promise<Engine> | undefined;
	#analyser: Promise<Analyser> | undefined;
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
		const saved = live?.plies === plies ? live : undefined;
		this.turn = saved?.turn ?? { startedAt: record.updatedAt, stoppedAt: null };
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
		void this.#botEngine?.then((e) => e.dispose());
		void this.#analyser?.then((a) => a.dispose());
		void this.#analysisEngine?.then((e) => e.dispose());
		for (const w of this.#waiters) w.resolve();
		this.#waiters = [];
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
		const counting =
			color === turnOf(this.liveFen) && this.record.moves.length >= 2 && this.phase.kind !== 'over';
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
	 * Plays the remote player's move, with the time they report left after it. A report of
	 * more time than they could have is cut to what they could have: no more than they had
	 * before the move, and no more than the turn left them as this device saw it pass, give or
	 * take `REMOTE_LATENCY_MS`. Returns why a move was refused: not their turn, or not a legal
	 * move.
	 */
	receive(uci: Uci, clockMs: number | null): 'ok' | 'turn' | 'illegal' {
		if (this.phase.kind !== 'remote' || !this.#isRemoteTurn()) return 'turn';
		if (!legalMoves(this.liveFen).includes(uci)) return 'illegal';
		this.#play(uci, this.#elapsed(), clockMs);
		this.#dispatch({ type: 'remoteMoved', outcome: outcomeOf(this.fens) });
		this.#commit();
		if (this.premoves.length) void this.#playPremove();
		return 'ok';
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

	/** `reported` is a remote mover's own account of its time left, which stands if it is possible. */
	#play(uci: Uci, spent: number, reported?: number | null) {
		const fenBefore = this.liveFen;
		const index = this.record.moves.length;
		const tc = this.record.timeControl;
		const mover = this.moverAt(index);
		const banked = this.#banked(mover);
		const timed = Math.max(0, banked - spent) + (tc?.incrementMs ?? 0);
		const seen = Math.max(0, banked - Math.max(0, spent - REMOTE_LATENCY_MS));
		const ceiling = Math.min(banked, seen) + (tc?.incrementMs ?? 0);
		const after =
			index < 2
				? banked
				: reported === undefined || reported === null
					? timed
					: Math.min(Math.max(0, reported), ceiling);
		const clocks = tc ? [...this.record.clocks, after] : this.record.clocks;
		this.record = {
			...this.record,
			moves: [...this.record.moves, uci],
			clocks,
			updatedAt: Date.now()
		};
		this.turn = { startedAt: Date.now(), stoppedAt: null };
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
		try {
			const started = Date.now();
			this.#botEngine ??= this.#deps.startEngine().then(async (engine) => {
				await engine.newGame();
				return engine;
			});
			let uci: Uci;
			let delayMs = 0;
			try {
				const choice = await chooseMove({
					bot,
					fen,
					history: this.record.moves,
					engine: await this.#botEngine,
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
			this.#held = uci;
			this.#stopClock();
			if (this.#coachWatching(humanIndex))
				await Promise.race([
					this.#until(() => this.judgements.has(humanIndex)),
					sleep(COACH_HOLD_MS, signal)
				]);
			if (signal.aborted) return;
			if (this.phase.kind === 'bot') this.#playHeld();
			else this.#commit();
		} finally {
			if (this.#botRun === run) this.#botRun = undefined;
		}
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

	/** Undoes your last move and the bot's reply. A remote player must agree first: see `takeBackTo`. */
	takeback(): void {
		const count = this.takebackSize;
		if (count === 0 || this.vsRemote) return;
		this.#cancelBot();
		this.#undo(count);
		this.record = { ...this.record, takebacks: this.record.takebacks + 1 };
		this.#dispatch({ type: 'takeback' });
		this.#commit();
	}

	/** Takes the game back to `plies` moves, as both players agreed. */
	takeBackTo(plies: number): boolean {
		const moves = this.record.moves.length;
		if (this.phase.kind === 'over' || plies < 0 || plies >= moves) return false;
		this.#cancelBot();
		this.#undo(moves - plies);
		this.record = { ...this.record, takebacks: this.record.takebacks + 1 };
		this.#dispatch({ type: 'takeback', remote: this.#isRemoteTurn() });
		this.#commit();
		return true;
	}

	/**
	 * Ends a game against a remote player the way the two sides settled it, at `plies` moves.
	 * A move of this side's that crossed the other side's message on the way is dropped, so
	 * both copies of the game end alike. False when that would drop the other side's move.
	 */
	settle(plies: number, settlement: Settlement): boolean {
		const moves = this.record.moves.length;
		if (this.phase.kind === 'over' || plies > moves) return false;
		for (let i = plies; i < moves; i++) if (this.moverAt(i) !== this.humanColor) return false;
		if (plies < moves) this.#undo(moves - plies);
		const event: GameEvent =
			settlement.type === 'timeout'
				? {
						...settlement,
						opponentCanWin: !positionOf(this.liveFen).hasInsufficientMaterial(
							other(settlement.color)
						)
					}
				: settlement;
		const next = this.#dispatch(event);
		this.#commit();
		return next.kind === 'over';
	}

	/**
	 * Takes the other side's copy of the game after a reconnect. The first `keep` moves must be
	 * this side's own, and stay as they are, clocks included; every move after them must be the
	 * remote player's, with its reported clock bounded as `receive` bounds one. False, changing
	 * nothing, when the copy breaks any of that, is not a legal game, or names a result that does
	 * not follow from its moves.
	 */
	adopt(copy: GameCopy, keep: number): boolean {
		const mine = this.record.moves;
		if (this.phase.kind === 'over' || keep < 0 || keep > mine.length || keep > copy.moves.length)
			return false;
		for (let i = 0; i < keep; i++) if (copy.moves[i] !== mine[i]) return false;
		for (let i = keep; i < copy.moves.length; i++)
			if (this.moverAt(i) !== this.remoteColor) return false;
		const outcome = this.#check(copy);
		if (outcome === false) return false;
		const timed = this.record.timeControl !== null;
		const result = copy.result ?? outcome;

		this.#cancelBot();
		if (mine.length > keep) this.#undo(mine.length - keep);
		for (let i = keep; i < copy.moves.length; i++)
			this.#play(copy.moves[i]!, this.#elapsed(), timed ? copy.clocks[i]! : null);
		this.record = { ...this.record, takebacks: copy.takebacks, updatedAt: Date.now() };
		this.viewing = null;
		this.hint = null;
		this.coachNote = null;
		this.premoves = [];
		if (result) {
			const over = { kind: 'over', result } as const;
			this.phase = over;
			this.#finish(over);
		} else this.phase = this.#isRemoteTurn() ? { kind: 'remote' } : { kind: 'human' };
		this.#commit();
		return true;
	}

	/**
	 * Replaces a finished game against a remote player with the other side's finished copy, when
	 * the two sides settled on that copy's ending. The first `keep` moves, which both copies
	 * share, keep this side's clocks. False, changing nothing, when the game is not over, or the
	 * copy has no result, is not a legal game, or names a result that does not follow from its
	 * moves.
	 */
	rewrite(copy: GameCopy, keep: number): boolean {
		const mine = this.record;
		if (this.phase.kind !== 'over' || !this.vsRemote || !copy.result) return false;
		if (keep < 0 || keep > mine.moves.length || keep > copy.moves.length) return false;
		for (let i = 0; i < keep; i++) if (copy.moves[i] !== mine.moves[i]) return false;
		if (this.#check(copy) === false) return false;
		const result = copy.result;
		this.record = {
			...mine,
			moves: [...copy.moves],
			clocks: mine.timeControl ? [...mine.clocks.slice(0, keep), ...copy.clocks.slice(keep)] : [],
			takebacks: copy.takebacks,
			result,
			updatedAt: Date.now()
		};
		for (const index of [...this.judgements.keys()])
			if (index >= keep) this.judgements.delete(index);
		for (const index of this.#coached) if (index >= keep) this.#coached.delete(index);
		this.viewing = null;
		this.phase = { kind: 'over', result };
		this.#commit();
		return true;
	}

	/**
	 * Ends a game against a remote player with an error, replacing any result it had: the two
	 * sides could not agree how it ended. Moves of this side's own after `plies` are dropped, as
	 * moves that crossed the other side's ending, so both copies keep the same moves.
	 */
	annul(plies: number = this.record.moves.length): void {
		if (!this.vsRemote) return;
		const moves = this.record.moves.length;
		let own = plies >= 0;
		for (let i = Math.max(0, plies); i < moves; i++) own &&= this.moverAt(i) === this.humanColor;
		if (own && plies < moves) {
			this.#cancelBot();
			const result = this.record.result;
			this.#undo(moves - plies);
			if (result) this.record = { ...this.record, result };
		}
		if (this.phase.kind !== 'over') {
			this.#dispatch({ type: 'failed' });
			this.#commit();
			return;
		}
		const result: GameResult = { winner: null, termination: 'error' };
		this.record = { ...this.record, result, updatedAt: Date.now() };
		this.phase = { kind: 'over', result };
		this.#commit();
	}

	/**
	 * Lowers the saved clocks of a finished game against a remote player to `clocks` wherever
	 * they are lower, as the two sides settled them. A clock is never raised.
	 */
	lowerClocks(clocks: readonly number[]): void {
		if (this.phase.kind !== 'over' || !this.vsRemote) return;
		const mine = this.record.clocks;
		const lowered = mine.map((ms, i) => Math.min(ms, clocks[i] ?? ms));
		if (lowered.every((ms, i) => ms === mine[i])) return;
		this.record = { ...this.record, clocks: lowered, updatedAt: Date.now() };
		this.#commit();
	}

	/**
	 * Whether a copy of this game is a legal one whose result follows from its moves: the
	 * outcome on the board, or null, when it is; false when it is not.
	 */
	#check(copy: GameCopy): GameResult | null | false {
		let fens: Fen[];
		try {
			fens = replay(this.record.startFen, copy.moves);
		} catch {
			return false;
		}
		if (this.record.timeControl !== null && copy.clocks.length !== copy.moves.length) return false;
		const outcome = outcomeOf(fens);
		const BOARD = ['checkmate', 'stalemate', 'insufficient', 'threefold', 'fifty-move'];
		const byBoard = copy.result && BOARD.includes(copy.result.termination);
		if (byBoard && JSON.stringify(outcome) !== JSON.stringify(copy.result)) return false;
		if (outcome && copy.result && !byBoard) return false;
		if (copy.result?.termination === 'timeout') {
			// The flag falls on the side to move, and the other side wins if it has mating material.
			const flagged = turnOf(fens.at(-1)!);
			const canWin = !positionOf(fens.at(-1)!).hasInsufficientMaterial(other(flagged));
			if (copy.result.winner !== (canWin ? other(flagged) : null)) return false;
		}
		return outcome;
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
		// A remote player answers an offer over the network; see `settle`.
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
		this.record = { ...this.record, result, updatedAt: Date.now() };
		this.hint = null;
		this.#deps.live.clear(this.record.id);
		this.#deps.sound('end');
		this.#deps.remote?.ended();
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
			this.#react(i, judgement);
		}
		this.#notify();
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
