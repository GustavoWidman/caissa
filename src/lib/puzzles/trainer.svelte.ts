import type { Fen, Uci } from '#lib/chess/types.ts';
import type { SoundKind } from '#lib/sound/synth.ts';
import type { PuzzleRecord, Store } from '#lib/store/index.ts';
import type { Band, Catalog } from './catalog.ts';
import type { Puzzle } from './index.ts';
import { ShardsUnavailable, nextPuzzle } from './pick.ts';
import { puzzleRating } from './rating.ts';
import { judge, lineOf, standardUci } from './solve.ts';

export interface TrainerDeps {
	/** Null where the browser keeps no data: puzzles still play, and nothing outlives the page. */
	readonly store: Promise<Store | null>;
	readonly catalog: Catalog;
	readonly load: (band: Band) => Promise<readonly Puzzle[]>;
	readonly random: () => number;
	readonly now: () => number;
	/** The sound of a move played from the position before it, or of a cue such as a solve. */
	readonly sound: (sound: { readonly fen: Fen; readonly uci: Uci } | SoundKind) => void;
}

/** How long a new puzzle shows before the opponent's first move, and a right move before the reply. */
export const SETUP_MS = 600;
export const REPLY_MS = 400;

/**
 * - `start`: the player to find the first move.
 * - `right`: the player's move was the solution's, and the reply is in.
 * - `wrong`: a move off the solution stands on the board.
 * - `retry`: the board is back before that move.
 * - `solved`: the player played the solution, or a mate, to the end.
 * - `shown`: the solution was played out for the player.
 */
export type Feedback = 'start' | 'right' | 'wrong' | 'retry' | 'solved' | 'shown';

export type TrainerPhase =
	| { readonly kind: 'loading' }
	| { readonly kind: 'playing' }
	/** No shard near the rating could load, as on a first visit without a network. */
	| { readonly kind: 'unavailable' }
	/** Every puzzle of the theme has been played. */
	| { readonly kind: 'exhausted' };

/**
 * The puzzle trainer: deals puzzles near the player's puzzle rating, plays the opponent's
 * moves, judges the player's, and keeps every puzzle dealt in the store as it goes, so a reload
 * resumes the one on the board.
 */
export class PuzzleTrainer {
	phase = $state.raw<TrainerPhase>({ kind: 'loading' });
	/** Every puzzle dealt, newest first, the one on the board included. */
	records = $state.raw<PuzzleRecord[]>([]);
	/** Whether the store has answered, so `records` and `rating` are the player's own. */
	known = $state(false);
	/** The puzzle on the board. */
	record = $state.raw<PuzzleRecord | null>(null);
	/** A move of the player's past the solution's moves: a wrong one, or a mate the solution did not give. */
	extra = $state.raw<Uci | null>(null);
	feedback = $state.raw<Feedback>('start');
	/** How much of a hint shows: 0 none, 1 the piece to move, 2 the move. */
	hint = $state(0);
	/** Set while the opponent's next move is on its way. */
	waiting = $state(false);
	/** The theme being trained, or null for a mix. */
	theme = $state.raw<string | null>(null);

	readonly rating = $derived(puzzleRating(this.records));

	readonly puzzle = $derived(this.record?.puzzle ?? null);
	readonly line = $derived(
		this.record ? lineOf(this.record.puzzle, this.record.progress, this.extra) : []
	);

	/** Whether the player may move: the puzzle is on, it is their turn, and nothing is pending. */
	readonly canMove = $derived(
		this.phase.kind === 'playing' &&
			!!this.record &&
			!this.record.done &&
			!this.waiting &&
			this.extra === null &&
			this.record.progress % 2 === 1
	);

	readonly #deps: TrainerDeps;
	#store: Store | null = null;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** Counts deals, so a deal that a later one overtook drops its result. */
	#deals = 0;

	constructor(deps: TrainerDeps) {
		this.#deps = deps;
	}

	/**
	 * Trains `theme`, or a mix for null: resumes the puzzle left unfinished in it, or deals one.
	 * A puzzle left unfinished in another theme is left over, as `next` leaves it. A `named`
	 * puzzle the store holds shows instead, as it was left, finished or not.
	 */
	async start(theme: string | null, named: string | null = null): Promise<void> {
		this.#store = await this.#deps.store;
		const list = (await this.#store?.puzzles.list().catch(() => undefined)) ?? [];
		const [open, ...older] = list;
		this.theme = theme;
		this.known = true;
		const kept = named === null ? undefined : list.find((r) => r.puzzle.id === named);
		if (kept) {
			this.records = list;
			this.#show(kept);
			return;
		}
		if (open && !open.done && open.theme === theme) {
			this.records = [open, ...older];
			this.#show(open);
			return;
		}
		const left =
			open && !open.done
				? { ...open, done: true, updatedAt: Math.max(this.#deps.now(), open.updatedAt) }
				: open;
		if (left && left !== open) this.#save(left);
		this.records = left ? [left, ...older] : [];
		await this.deal();
	}

	/** Leaves the puzzle on the board, if it is not over, and deals the next. */
	async next(): Promise<void> {
		if (this.record && !this.record.done) this.#update({ done: true });
		await this.deal();
	}

	/** Trains a theme, or a mix for null, from the next puzzle on. */
	async train(theme: string | null): Promise<void> {
		this.theme = theme;
		await this.next();
	}

	async deal(): Promise<void> {
		const deal = ++this.#deals;
		this.#stop();
		this.phase = { kind: 'loading' };
		let puzzle: Puzzle | undefined;
		try {
			puzzle = await nextPuzzle(this.#deps.catalog, this.#deps.load, {
				rating: this.rating.rating,
				theme: this.theme,
				played: new Set(this.records.map((r) => r.puzzle.id)),
				random: this.#deps.random
			});
		} catch (error) {
			if (deal !== this.#deals) return;
			if (!(error instanceof ShardsUnavailable)) throw error;
			this.phase = { kind: 'unavailable' };
			return;
		}
		if (deal !== this.#deals) return;
		if (!puzzle) {
			this.phase = { kind: 'exhausted' };
			return;
		}
		const now = this.#deps.now();
		const record: PuzzleRecord = {
			puzzle,
			createdAt: now,
			updatedAt: now,
			deleted: false,
			theme: this.theme,
			progress: 0,
			result: null,
			done: false
		};
		this.records = [record, ...this.records];
		this.#save(record);
		this.#show(record);
	}

	/** Puts a puzzle on the board, and plays the opponent's move if one is due. */
	#show(record: PuzzleRecord) {
		this.#stop();
		this.record = record;
		this.extra = null;
		this.hint = 0;
		this.feedback = record.done ? 'solved' : record.result ? 'retry' : 'start';
		this.phase = { kind: 'playing' };
		if (!record.done && record.progress % 2 === 0)
			this.#after(record.progress === 0 ? SETUP_MS : REPLY_MS, () => this.#reply());
	}

	/** Plays the puzzle's next move, the opponent's. */
	#reply() {
		const record = this.record;
		if (!record || record.done || record.progress % 2 === 1) return;
		const uci = record.puzzle.moves[record.progress]!;
		this.#deps.sound({ fen: this.line.at(-1)!, uci });
		this.#update({ progress: record.progress + 1 });
	}

	/** Takes the player's move. */
	move(played: Uci): void {
		const record = this.record;
		const fen = this.line.at(-1);
		const uci = fen && standardUci(fen, played);
		if (!record || !fen || !uci || !this.canMove) return;
		const verdict = judge(record.puzzle, record.progress, uci);
		this.hint = 0;
		if (verdict === 'wrong') {
			this.#deps.sound('illegal');
			this.extra = uci;
			this.feedback = 'wrong';
			this.#settle(false);
			return;
		}
		this.#deps.sound({ fen, uci });
		const solution = record.puzzle.moves[record.progress] === uci;
		if (verdict === 'right') {
			this.feedback = 'right';
			this.#update({ progress: record.progress + 1 });
			this.#after(REPLY_MS, () => this.#reply());
			return;
		}
		if (!solution) this.extra = uci;
		this.feedback = 'solved';
		this.#update({
			progress: solution ? record.progress + 1 : record.progress,
			done: true,
			result: record.result ?? { win: true, at: this.#deps.now() }
		});
		this.#deps.sound('end');
	}

	/** Takes the wrong move back for another try. */
	retry(): void {
		if (this.feedback !== 'wrong') return;
		this.extra = null;
		this.feedback = 'retry';
	}

	/** Shows the piece to move, then the move. Either counts the puzzle as failed. */
	showHint(): void {
		if (!this.canMove) return;
		this.hint = Math.min(2, this.hint + 1);
		this.#settle(false);
	}

	/** Plays the rest of the solution out. It counts the puzzle as failed. */
	showSolution(): void {
		const record = this.record;
		if (!record || record.done) return;
		this.#stop();
		this.extra = null;
		this.hint = 0;
		this.feedback = 'shown';
		this.#update({
			progress: record.puzzle.moves.length,
			done: true,
			result: record.result ?? { win: false, at: this.#deps.now() }
		});
	}

	dispose(): void {
		this.#stop();
		this.#deals++;
	}

	/** Settles the result once: later wins and losses leave it as it is. */
	#settle(win: boolean) {
		if (this.record && !this.record.result) this.#update({ result: { win, at: this.#deps.now() } });
	}

	#update(patch: Partial<Pick<PuzzleRecord, 'progress' | 'result' | 'done'>>) {
		const record = this.record;
		if (!record) return;
		const next = { ...record, ...patch, updatedAt: Math.max(this.#deps.now(), record.updatedAt) };
		this.record = next;
		this.records = this.records.map((r) => (r.puzzle.id === next.puzzle.id ? next : r));
		this.#save(next);
	}

	#save(record: PuzzleRecord) {
		void this.#store?.puzzles.put(record).catch(() => undefined);
	}

	#after(ms: number, run: () => void) {
		this.#stop();
		this.waiting = true;
		this.#timer = setTimeout(() => {
			this.waiting = false;
			this.#timer = undefined;
			run();
		}, ms);
	}

	#stop() {
		clearTimeout(this.#timer);
		this.#timer = undefined;
		this.waiting = false;
	}
}
