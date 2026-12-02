import { START_FEN } from '#lib/chess/position.ts';
import type { Color, Uci } from '#lib/chess/types.ts';
import { GameSession, type PlayedMove, type SessionDeps } from '#lib/game/session.svelte.ts';
import { newGameId, type GameRecord } from '#lib/store/index.ts';
import { randomBytes, toBase64Url } from './bytes.ts';
import {
	ABANDON_MS,
	ALIVE_MS,
	ANSWER_MS,
	FLAG_GRACE_MS,
	SLACK_MS,
	canClaimAbandon,
	canClaimFlag
} from './clock.ts';
import { otherRole, type Role } from './crypto.ts';
import type { Link, LinkState } from './link.ts';
import {
	initLobby,
	lobbyStore,
	type LobbyAction,
	type LobbyState,
	type LobbyStore
} from './lobby.ts';
import {
	advance,
	banked,
	initial,
	moverAt,
	step,
	type Body,
	type Entry,
	type GameState,
	type Rules,
	type Spot
} from './log.ts';
import {
	LOBBY_TYPES,
	MAX_ENTRIES,
	parseMessage,
	type GameMessage,
	type LobbyMessage,
	type Message,
	type Profile
} from './protocol.ts';
import { colorsOf, type Terms } from './terms.ts';

const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');

export interface Offer {
	readonly by: 'me' | 'peer';
	/** Moves on the board when it was made. */
	readonly ply: number;
}

export interface TakebackOffer extends Offer {
	/** The number of moves left after the takeback. */
	readonly to: number;
}

export interface Offers {
	readonly draw: Offer | null;
	readonly takeback: TakebackOffer | null;
	readonly rematch: 'me' | 'peer' | null;
}

const NO_OFFERS: Offers = { draw: null, takeback: null, rematch: null };

/** An act of the guest's that the host has not answered yet. */
export interface Proposal {
	readonly pid: string;
	/** How many entries of the log the guest had when it made the proposal. */
	readonly after: number;
	readonly body: Body;
	/** When it was made, by this device's clock. */
	readonly at: number;
}

/** A proposal of the guest's that the host refused. */
export interface Refusal {
	readonly pid: string;
	readonly after: number;
	readonly body: Body;
	/** When it was made, by this device's clock. */
	readonly at: number;
	/** How many entries the host's log had when it refused. */
	readonly seq: number;
}

/**
 * The guest's dispute: of entry `at`, or, with `pid`, of what became of that proposal when the
 * log was `at` entries long. A `firm` dispute is of an entry no honest host sends, which no
 * answer of the host's can lift; a `held` one is of an entry the rules refuse, which stays out
 * of this side's log with everything after it.
 */
export interface Dispute {
	readonly at: number;
	readonly pid?: string;
	readonly reason: string;
	readonly firm?: boolean;
	readonly held?: boolean;
}

/**
 * What a side holds of the game in play beyond its saved record, which a reload must keep: the
 * game's log as far as it has it, and for the guest its proposals still unanswered, those the
 * host refused, and its dispute of the game, if it made one. The host also keeps the previous
 * game's log, which a guest that missed its end still asks for.
 */
export interface Pending {
	readonly log: readonly Entry[];
	readonly proposals: readonly Proposal[];
	readonly refused?: readonly Refusal[];
	readonly previous: { readonly game: number; readonly log: readonly Entry[] } | null;
	readonly dispute: Dispute | null;
}

const NOTHING_PENDING: Pending = {
	log: [],
	proposals: [],
	refused: [],
	previous: null,
	dispute: null
};

/**
 * What a page keeps for a room, so that a reload picks the match up where it was. The lobby
 * carries this side's secret and its commitments, which must outlive the page once it has
 * said ready: the other side holds this side to them.
 */
export interface Kept {
	readonly lobby: LobbyState;
	/** 0 for the first game in the room, one more for each rematch. */
	readonly game: number;
	/** The record of that game, once it has begun. */
	readonly gameId: string | null;
	/** That game's log, and what this side waits to hear back about in it. */
	readonly pending: Pending;
	/**
	 * When the page last kept anything, which it does at least every `ALIVE_MS` in a game: a
	 * reload counts the page as gone from then on.
	 */
	readonly aliveAt: number;
}

/** A match to pick up again, as when the page reloads: what it kept, and the game's record. */
export interface Resume {
	readonly lobby: LobbyState;
	readonly game: number;
	/**
	 * The latest saved copy of the game named by `gameId`, or null if none reached the store: the
	 * game is then rebuilt under that id from its log.
	 */
	readonly record: GameRecord | null;
	readonly gameId?: string | null;
	readonly pending?: Pending;
	readonly aliveAt?: number;
}

export interface MatchOptions {
	readonly link: Link;
	readonly role: Role;
	readonly me: Profile;
	/** This app's version, told to the other side. */
	readonly app: string;
	/** The host's opening terms. */
	readonly terms?: Terms;
	/** Each game's session needs, but for the remote hooks, which the match supplies. */
	readonly deps: Omit<SessionDeps, 'remote'>;
	/** The secret for the colour draw; random unless a test fixes it. */
	readonly secret?: string;
	readonly resume?: Resume;
	/**
	 * Called with what to keep for a reload whenever it changes. Nothing is sent to the other
	 * side until what was kept before it has been kept.
	 */
	readonly keep?: (kept: Kept) => void | Promise<void>;
	/** How often claims are reconsidered. */
	readonly tickMs?: number;
	/**
	 * How far past zero the other side's clock must run here before a claim, and how near zero
	 * this side's own clock must be for it to stand behind the other side's claim.
	 */
	readonly flagGraceMs?: number;
	readonly abandonMs?: number;
	/** How much of a turn the network may take beyond the mover's report: `SLACK_MS`. */
	readonly slackMs?: number;
	/** How long a proposal may wait for an answer while the two can hear each other. */
	readonly answerMs?: number;
}

/** A finished or fresh game record against a friend, from this device's side. */
export function friendGame(options: {
	readonly color: Color;
	readonly me: string;
	readonly friend: string;
	readonly terms: Terms;
	readonly role: Role;
	/** The id of a game picked up again; a new one otherwise. */
	readonly id?: string;
}): GameRecord {
	const { color, terms, role } = options;
	const now = Date.now();
	const mine = terms.aids[role];
	const theirs = terms.aids[otherRole(role)];
	const me = { kind: 'human', name: options.me } as const;
	const friend = { kind: 'friend', name: options.friend } as const;
	return {
		id: (options.id as GameRecord['id'] | undefined) ?? newGameId(),
		createdAt: now,
		updatedAt: now,
		deleted: false,
		white: color === 'white' ? me : friend,
		black: color === 'white' ? friend : me,
		startFen: START_FEN,
		moves: [],
		clocks: [],
		timeControl: terms.clock,
		assists: mine,
		aids: color === 'white' ? { white: mine, black: theirs } : { white: theirs, black: mine },
		takebacks: 0,
		hints: 0,
		result: null
	};
}

/** A stretch of time; the last one of a list may still be open. */
interface Span {
	readonly from: number;
	to: number | null;
}

const SPANS_KEPT = 256;

/** Opens or closes the last span of a list. */
function mark(spans: Span[], on: boolean, now = Date.now()) {
	const last = spans.at(-1);
	if (on && (!last || last.to !== null)) spans.push({ from: now, to: null });
	else if (!on && last && last.to === null) last.to = now;
	if (spans.length > SPANS_KEPT) spans.splice(0, spans.length - SPANS_KEPT);
}

/** How much of `[from, to]` the spans cover. */
function within(spans: readonly Span[], from: number, to: number): number {
	let ms = 0;
	for (const span of spans)
		ms += Math.max(0, Math.min(span.to ?? to, to) - Math.max(span.from, from));
	return ms;
}

/** Whether two flat objects hold the same values under the same keys. */
function same(a: object, b: object): boolean {
	const x = a as Record<string, unknown>;
	const y = b as Record<string, unknown>;
	const keys = Object.keys(x);
	return keys.length === Object.keys(y).length && keys.every((k) => Object.is(x[k], y[k]));
}

const newPid = () => toBase64Url(randomBytes(9));

const ERROR = { winner: null, termination: 'error' } as const;

/** The host answers `since` at most this often. */
const SINCE_MS = 1_000;
/** Refusals the host remembers, for the guest's disputes of them. */
const REFUSALS_KEPT = 64;
/** Refusals the guest remembers. */
const REFUSED_KEPT = 32;

const isUp = (state: LinkState) => state === 'relayed' || state === 'direct';

/**
 * A match against a friend on another device: the lobby, then one game after another in the
 * same room, each rematch with colours swapped.
 *
 * Each game is a log the host orders (see `log.ts`). The host appends its own acts, and the
 * guest's proposals as they arrive, and sends every entry it appends; both sides make their
 * game, the moves, clocks, takebacks and result they save, from that log alone, so two honest
 * sides always save the same game. A race, as two resignations or an acceptance crossing a
 * move, is settled by the order the host gave the log.
 *
 * The guest shows its own acts at once and rolls them back if the log puts something else
 * first, or the host refuses them. It checks every entry: its own acts must be ones it
 * proposed, the host's moves legal and their reported time no longer than the turn allowed, and
 * an ending must follow from the board, from the host's own act, or from an act of the guest's;
 * a claim against the guest stands only if the guest's own clock or page bear it out. It checks
 * every refusal too, once it has the log as far as the host had it: an act the rules allowed
 * there, or a claim the host's clock or presence did not bear out, is disputed, and so is a
 * proposal the host leaves unanswered for `ANSWER_MS` while the two can hear each other. A
 * dispute ends the game with an error on the guest's side and tells the host, which answers
 * every dispute: with a void in the log when the log's rules allow one, or with an overrule,
 * which the guest takes only once its own log shows the rules refused the void.
 *
 * The host checks the guest's proposals the same way, against its own clock and page, and
 * refuses what fails; the game goes on.
 *
 * Each side times a turn of the other's from when it sent, or appended, the act that began it,
 * so the other side's time includes the network's, give or take `SLACK_MS`. Only a page gone,
 * closed or killed, counts as absence for abandonment: a socket that drops does not.
 */
export class OnlineMatch {
	lobby: LobbyState = $state.raw()!;
	connection: LinkState = $state('connecting');
	peerPresent = $state(false);
	/** The game being played or last played; null in the lobby. */
	session: GameSession | null = $state.raw(null);
	/** 0 for the first game, one more for each rematch. */
	game = $state(0);
	color: Color | null = $state(null);
	offers: Offers = $state.raw(NO_OFFERS);
	/** What this player may claim right now. */
	claims = $state.raw({ flag: false, abandon: false });
	/** Why the game ended with an error, if it did. */
	error = $state<string | null>(null);

	readonly role: Role;
	readonly lobbyStore: LobbyStore;
	readonly #link: Link;
	readonly #o: MatchOptions;
	readonly #off: (() => void)[] = [];
	#ticker: ReturnType<typeof setInterval>;
	#closed = false;
	/** Since when the other side has been away, for this player's claims; null while it is here. */
	#awaySince: number | null = Date.now();
	/** When this side was off the link: its relay socket and direct path down, or its page gone. */
	readonly #down: Span[] = [];
	/** When this side's page was gone, between a page that last said it was here and its reload. */
	readonly #gone: Span[] = [];
	/** When the two sides could not hear each other: either one off the link. */
	readonly #apart: Span[] = [];
	/** When the guest's dispute stood, and with it the game on its side. */
	readonly #paused: Span[] = [];
	/** When this side last kept what it holds. */
	#aliveAt = 0;
	/** What was kept last, which every send waits for. */
	#kept: Promise<void> = Promise.resolve();
	#sends: Promise<void> = Promise.resolve();

	#rules: Rules | null = null;
	/** The game's log, as far as this side has it. */
	#log: Entry[] = [];
	#state: GameState | null = null;
	#previous: Pending['previous'] = null;
	/** The guest's proposals the host has not answered. */
	#proposals: Proposal[] = [];
	/** The guest's proposals the host refused. */
	#refused: Refusal[] = [];
	/** The refusals the guest has checked against the log. */
	readonly #judged = new Set<string>();
	/** The guest's dispute, which ended the game with an error on its side. */
	#dispute: Dispute | null = null;
	/** The host's overrule of the guest's dispute, waiting for the log as far as the host had it. */
	#overrule: Extract<GameMessage, { type: 'overrule' }> | null = null;
	/** An entry that failed the guest's checks while its dispute stood, disputed if that is lifted. */
	#later: Dispute | null = null;
	/** How much later than the host this side began its turn, as far as it can tell. */
	#lag: number | null = null;
	/** When this side sent its takeback request, once the host has it in the log. */
	#askedAt: number | null = null;
	/** The guest's proposals the host refused: the log's length then, and what was refused. */
	readonly #refusals = new Map<
		string,
		{ readonly seq: number; readonly after: number; readonly body: Body }
	>();
	/** The `since` requests the host has yet to answer: by game, the first entry wanted. */
	readonly #asked = new Map<number, number>();
	/** What the host has sent in answer to `since` to this run of the guest: by game, a range. */
	readonly #answered = new Map<number, { readonly from: number; readonly to: number }>();
	#answeredAt = 0;
	#answering: ReturnType<typeof setTimeout> | undefined;
	/** The game as the log had it after its first `n` entries, for the last `n` asked. */
	#prefix: { readonly n: number; readonly state: GameState } | null = null;
	/** When the turn on the board in the log began, by this device's clock. */
	#turnAt = Date.now();
	/** This side's takeback request it stopped waiting on. */
	#cancelled: string | null = null;
	/**
	 * The guest's wish for the next game, held back until the log has ended this one: a rematch
	 * is taken only by a side that has the game's end.
	 */
	#wish = false;
	/** The game as it stood before the entry the guest disputed. */
	#voided: { readonly at: number; readonly state: GameState } | null = null;

	constructor(options: MatchOptions) {
		this.#o = options;
		this.role = options.role;
		this.#link = options.link;
		const { resume } = options;
		this.lobbyStore = lobbyStore(
			resume?.lobby ??
				initLobby({
					role: options.role,
					me: options.me,
					app: options.app,
					secret: options.secret ?? crypto.randomUUID(),
					terms: options.terms
				}),
			(message) => this.#send(message)
		);
		this.lobby = this.lobbyStore.state;
		// A page that reloads was gone since it last said it was here, or saved the game.
		const now = Date.now();
		const since = resume ? Math.min(now, resume.aliveAt ?? resume.record?.updatedAt ?? now) : now;
		this.#gone.push({ from: since, to: now });
		this.#down.push({ from: since, to: null });
		this.#apart.push({ from: since, to: null });
		this.game = resume?.game ?? 0;
		const id = resume?.record?.id ?? resume?.gameId ?? null;
		if (resume && id !== null && this.lobby.lock?.hostColor)
			this.#begin(resume.game, resume.record, resume.pending ?? NOTHING_PENDING, id, since);
		this.#off.push(
			this.lobbyStore.subscribe((state) => {
				this.lobby = state;
				this.#keep();
				this.#maybeStart();
			}),
			this.#link.on('message', (body) => this.#receive(body)),
			this.#link.on('session', ({ restarted }) => {
				// A new run of the guest has none of what was sent to the run before.
				this.#answered.clear();
				this.lobbyStore.dispatch({ type: 'connected', restarted });
				this.#catchUp();
			}),
			this.#link.on('state', (state) => {
				const was = this.connection;
				this.connection = state;
				mark(this.#down, !isUp(state));
				if (was === 'reconnecting' && isUp(state)) this.#catchUp();
			}),
			this.#link.on('peer', (present) => {
				this.peerPresent = present;
				this.#awaySince = present ? null : (this.#awaySince ?? Date.now());
				mark(this.#apart, !present);
				this.#tick();
			})
		);
		this.connection = this.#link.state;
		mark(this.#down, !isUp(this.connection));
		this.peerPresent = this.#link.peerPresent;
		mark(this.#apart, !this.peerPresent);
		if (this.peerPresent) this.#awaySince = null;
		this.#ticker = setInterval(() => this.#tick(), options.tickMs ?? 500);
	}

	/** Changes the terms or readiness in the lobby. */
	act(action: Exclude<LobbyAction, { type: 'connected' | 'received' }>): void {
		this.lobbyStore.dispatch(action);
	}

	get #playing(): GameSession | null {
		const s = this.session;
		return s && s.phase.kind !== 'over' && !this.#closed ? s : null;
	}

	get #grace(): number {
		return this.#o.flagGraceMs ?? FLAG_GRACE_MS;
	}

	get #abandonMs(): number {
		return this.#o.abandonMs ?? ABANDON_MS;
	}

	get #slack(): number {
		return this.#o.slackMs ?? SLACK_MS;
	}

	/** Sends a message once everything kept before it has been kept, in the order sent. */
	#send(message: Message) {
		if (this.#closed) return;
		const kept = this.#kept;
		this.#sends = this.#sends
			.then(() => kept)
			.then(() => {
				if (!this.#closed) this.#link.send(message);
			});
	}

	#maybeStart() {
		const lock = this.lobby.lock;
		if (this.session || !lock?.hostColor) return;
		this.#begin(this.game, null, NOTHING_PENDING);
	}

	#keep() {
		this.#aliveAt = Date.now();
		const kept = this.#o.keep?.({
			lobby: this.lobby,
			game: this.game,
			gameId: this.session?.record.id ?? null,
			pending: {
				log: [...this.#log],
				proposals: [...this.#proposals],
				refused: [...this.#refused],
				previous: this.#previous,
				dispute: this.#dispute
			},
			aliveAt: this.#aliveAt
		});
		// A store that fails to keep is no reason to stop playing.
		if (kept) this.#kept = kept.catch(() => undefined);
	}

	/** What the terms fix for game `index`: colours swap from one game to the next. */
	#rulesFor(index: number): Rules {
		const lock = this.lobby.lock!;
		const hostColor = index % 2 === 0 ? lock.hostColor! : other(lock.hostColor!);
		const { aids } = lock.terms;
		return {
			startFen: START_FEN,
			clock: lock.terms.clock,
			colors: colorsOf(hostColor),
			takebacks: { host: aids.host.takebacks, guest: aids.guest.takebacks }
		};
	}

	/**
	 * Starts game `index`, or picks up `record` for it with what was kept of its log; a game kept
	 * under `id` whose record never reached the store is rebuilt from the log, its turn taken to
	 * have begun no later than `since`.
	 */
	#begin(
		index: number,
		record: GameRecord | null,
		pending: Pending,
		id?: string,
		since = Date.now()
	) {
		const rules = this.#rulesFor(index);
		const color = rules.colors[this.role];
		const game =
			record ??
			friendGame({
				color,
				me: this.#o.me.name,
				friend: this.lobby.peer?.name ?? 'Friend',
				terms: this.lobby.lock!.terms,
				role: this.role,
				id
			});
		this.session?.dispose();
		this.game = index;
		this.color = color;
		this.offers = NO_OFFERS;
		this.#rules = rules;
		// The log as kept, as far as it follows the rules: a page never keeps more than it checked.
		this.#log = [];
		this.#state = initial(rules);
		for (const entry of pending.log) {
			const next = advance(this.#log, this.#state, entry, rules);
			if (typeof next === 'string') break;
			this.#log.push(entry);
			this.#state = next;
		}
		this.#previous = pending.previous;
		const guest = this.role === 'guest';
		this.#proposals = guest ? [...pending.proposals] : [];
		this.#refused = guest ? [...(pending.refused ?? [])] : [];
		this.#judged.clear();
		this.#dispute = guest ? pending.dispute : null;
		this.#overrule = null;
		this.#later = null;
		this.#lag = null;
		this.#askedAt = null;
		this.#refusals.clear();
		this.#prefix = null;
		this.#voided = null;
		if (this.#dispute) mark(this.#paused, true);
		this.error =
			this.#dispute?.reason ??
			(this.#state.result?.termination === 'error' ? this.#voidReason() : null);
		this.#cancelled = null;
		this.#wish = false;
		const session = new GameSession(game, {
			...this.#o.deps,
			remote: {
				moved: (move) => this.#moved(session, move),
				flagged: () => this.#flagged(session)
			}
		});
		this.session = session;
		// A turn picked up after a reload began before the page went away.
		this.#turnAt = record ? session.turn.startedAt : id !== undefined ? since : Date.now();
		this.#show();
		session.start();
		this.#keep();
		this.#tick();
		if (this.#state.next) this.#next();
		else this.#settle();
	}

	/** Moves on to the next game, which both sides took in this one's log. */
	#next() {
		const previous = { game: this.game, log: this.#log };
		this.#begin(this.game + 1, null, { ...NOTHING_PENDING, previous });
	}

	/** The game as this side shows it: the log, and the guest's proposals on top. */
	#projection(): GameState {
		const state = this.#state!;
		if (this.#dispute) {
			const before = this.#before(this.#dispute.at);
			return {
				...before,
				result: ERROR,
				draw: null,
				takeback: null,
				rematch: state.result ? state.rematch : null
			};
		}
		let shown = state;
		for (const { body } of this.#proposals) {
			const next = step(shown, 'guest', body, this.#rules!);
			if (typeof next !== 'string') shown = next;
		}
		return shown;
	}

	#voidReason(): string {
		return this.role === 'host'
			? 'the other side could not follow the game'
			: 'this side disputed the game';
	}

	/** The game as the log had it before entry `at`. */
	#before(at: number): GameState {
		if (this.#voided?.at === at) return this.#voided.state;
		const state = this.#stateAt(at);
		this.#voided = { at, state };
		return state;
	}

	/** The game as the log had it after its first `n` entries. */
	#stateAt(n: number): GameState {
		if (n >= this.#log.length) return this.#state!;
		if (this.#prefix?.n === n) return this.#prefix.state;
		let state = initial(this.#rules!);
		for (const entry of this.#log.slice(0, n)) {
			const next = advance(this.#log.slice(0, entry.seq), state, entry, this.#rules!);
			if (typeof next === 'string') break;
			state = next;
		}
		this.#prefix = { n, state };
		return state;
	}

	/**
	 * Why the log's rules refuse the void `body` when the log has its first `n` entries, or null
	 * when they allow it.
	 */
	#voidRefused(body: Extract<Body, { t: 'void' }>, n = this.#log.length): string | null {
		const log = this.#log.slice(0, n);
		const entry: Entry = { seq: n, by: 'guest', pid: null, after: null, body };
		const next = advance(log, this.#stateAt(n), entry, this.#rules!);
		return typeof next === 'string' ? next : null;
	}

	/** Whether the rules let the guest's refused proposal stand where the host refused it. */
	#refusalFair(r: Refusal): boolean {
		const entry: Entry = { seq: r.seq, by: 'guest', pid: r.pid, after: r.after, body: r.body };
		const log = this.#log.slice(0, r.seq);
		return typeof advance(log, this.#stateAt(r.seq), entry, this.#rules!) === 'string';
	}

	/**
	 * When this side's own turn began, as far as its clock goes: the time its dispute stood, the
	 * game halted on its side, is no part of it.
	 */
	get #ownTurnAt(): number {
		return this.#turnAt + within(this.#paused, this.#turnAt, Date.now());
	}

	/** Makes the session and the offers show the game as it stands. */
	#show() {
		const s = this.session;
		if (!s || !this.#state) return;
		const p = this.#projection();
		s.follow(
			{ moves: p.moves, clocks: p.clocks, takebacks: p.takebacks, result: p.result },
			this.#ownTurnAt
		);
		const whose = (by: Role) => (by === this.role ? 'me' : 'peer');
		const { draw, takeback, rematch } = p;
		const cancelled = takeback && this.#cancelled === `${p.takebacks}:${takeback.ply}`;
		this.offers = {
			draw: draw && { by: whose(draw.by), ply: draw.ply },
			takeback:
				takeback && !cancelled
					? { by: whose(takeback.by), ply: takeback.ply, to: takeback.to }
					: null,
			rematch: this.#wish ? 'me' : rematch && whose(rematch.by)
		};
		this.#tick();
	}

	/** Where the game on the board stands, for an act made here. */
	get #spot(): Spot {
		const p = this.#projection();
		return { ply: p.moves.length, takebacks: p.takebacks };
	}

	/**
	 * Does `body` as this side: the host appends it to the log; the guest proposes it and shows
	 * it at once. False when the rules refuse it as the game stands.
	 */
	#act(body: Body): boolean {
		if (!this.session || !this.#state || this.#closed) return false;
		if (this.role === 'host') return this.#append('host', body) === null;
		if (body.t === 'rematch' && (!this.#state.result || this.#dispute)) {
			this.#wish = true;
			this.#show();
			return true;
		}
		if (typeof step(this.#projection(), 'guest', body, this.#rules!) === 'string') {
			this.#show();
			return false;
		}
		const proposal: Proposal = { pid: newPid(), after: this.#log.length, body, at: Date.now() };
		this.#proposals.push(proposal);
		this.#keep();
		this.#send({ type: 'act', game: this.game, pid: proposal.pid, after: proposal.after, body });
		this.#show();
		return true;
	}

	/** A move made on the session, premoves included. */
	#moved(session: GameSession, { ply, uci, clockMs }: PlayedMove) {
		if (this.session !== session) return;
		const { takebacks } = session.record;
		if (!this.#act({ t: 'move', ply, takebacks, uci, clockMs })) this.#show();
	}

	/** This side's own flag fell on the session. */
	#flagged(session: GameSession) {
		if (this.session !== session || !this.color) return;
		const { moves, takebacks } = session.record;
		const body = { t: 'flag', ply: moves.length, takebacks, color: this.color } as const;
		if (!this.#act(body)) this.#show();
	}

	/** The host appends an entry, keeps the log and sends it: null, or why the rules refuse it. */
	#append(by: Role, body: Body, pid: string | null = null, after: number | null = null) {
		const entry: Entry = { seq: this.#log.length, by, pid, after, body };
		const next = advance(this.#log, this.#state!, entry, this.#rules!);
		if (typeof next === 'string') return next;
		this.#apply(entry, next);
		// Kept before it is sent, so the guest never holds an entry a reload here would lose.
		this.#keep();
		this.#send({ type: 'entry', game: this.game, entry });
		this.#show();
		if (next.next) this.#next();
		return null;
	}

	/**
	 * Takes an entry into the log. `sentAt` is when this side sent the proposal the entry
	 * carries, if it is the guest's own.
	 */
	#apply(entry: Entry, next: GameState, sentAt?: number) {
		const before = this.#state!;
		const now = Date.now();
		this.#log.push(entry);
		this.#state = next;
		if (entry.body.t === 'void') this.error = this.#dispute?.reason ?? this.#voidReason();
		if (entry.body.t === 'takeback' && sentAt !== undefined) this.#askedAt = sentAt;
		if (next.moves.length === before.moves.length && next.takebacks === before.takebacks) return;
		const turnAt = this.#turnAt;
		this.#turnAt = now;
		this.#lag = null;
		const rules = this.#rules!;
		const inc = rules.clock?.incrementMs ?? 0;
		const guest = this.role === 'guest';
		if (next.takebacks > before.takebacks) {
			// The turn taken back to resumes with the time it had already used.
			const index = next.moves.length;
			const after = before.clocks[index];
			if (rules.clock && index >= 2 && after !== undefined) {
				const color = moverAt(rules, index);
				this.#turnAt = now - Math.max(0, banked(next, rules, color) + inc - after);
			}
			// The host began the turn when it took the request, no earlier than it was sent.
			if (guest && this.#askedAt !== null) this.#lag = Math.max(0, now - this.#askedAt);
			this.#askedAt = null;
		} else if (guest && entry.by === 'guest' && sentAt !== undefined) {
			// The host's turn began, as far as this side can know, when it sent the move.
			this.#turnAt = Math.min(now, sentAt);
		} else if (entry.by !== this.role && entry.body.t === 'move') {
			// The other side's move may have reached this side late because this side was off the
			// link: that time was this side's turn too, but never more of it than the other side's
			// report leaves.
			const mover = rules.colors[entry.by];
			const spent =
				rules.clock && entry.body.clockMs !== null
					? Math.max(0, banked(before, rules, mover) + inc - entry.body.clockMs)
					: 0;
			const reported = turnAt + spent;
			const away = now - within(this.#down, turnAt, now);
			this.#turnAt = Math.min(now, Math.max(reported, away));
			// What the host's turn took beyond its report: the network's share, no less than how
			// late the move reached this side.
			if (guest) this.#lag = Math.max(0, now - turnAt - spent);
		}
	}

	#receive(body: unknown) {
		const message = parseMessage(body);
		if (!message) {
			// Nothing in the log can answer for a message that never parsed, so no dispute can
			// void anything over it: the guest asks for the log again instead.
			if (this.role === 'guest' && this.session) this.#askSince();
			return;
		}
		if (LOBBY_TYPES.has(message.type))
			return this.lobbyStore.dispatch({ type: 'received', message: message as LobbyMessage });
		const m = message as GameMessage;
		if (this.role === 'host') {
			if (m.type === 'act') this.#onAct(m);
			else if (m.type === 'since') this.#onSince(m);
			else if (m.type === 'dispute') this.#onDispute(m);
		} else {
			if (m.type === 'entry') this.#onEntry(m.game, m.entry);
			else if (m.type === 'entries') for (const e of m.entries) this.#onEntry(m.game, e);
			else if (m.type === 'refuse') this.#onRefuse(m);
			else if (m.type === 'overrule') this.#onOverrule(m);
		}
	}

	#askSince() {
		this.#send({ type: 'since', game: this.game, seq: this.#log.length });
	}

	/** The guest asks for what it may have missed and sends again what it has not heard back about. */
	#catchUp() {
		if (this.role !== 'guest' || !this.session) return;
		this.#askSince();
		for (const { pid, after, body } of this.#proposals)
			this.#send({ type: 'act', game: this.game, pid, after, body });
		const d = this.#dispute;
		if (d) this.#send(this.#disputeMessage(d));
	}

	#disputeMessage({ at, pid, reason }: Dispute): GameMessage {
		return { type: 'dispute', game: this.game, at, ...(pid === undefined ? {} : { pid }), reason };
	}

	// The host's side.

	#onAct(m: Extract<GameMessage, { type: 'act' }>) {
		const previous = this.#previous;
		if (previous && m.game === previous.game) {
			// An act sent again after its game ended: answered already, or now too late.
			if (!previous.log.some((e) => e.pid === m.pid)) {
				const seq = previous.log.length;
				this.#send({ type: 'refuse', game: m.game, pid: m.pid, reason: 'the game is over', seq });
			}
			return;
		}
		if (m.game !== this.game || !this.#state || this.#closed) return;
		if (this.#log.some((e) => e.pid === m.pid)) return;
		const seq = this.#log.length;
		const reason = this.#admit(m);
		if (reason === null) return;
		this.#refusals.delete(m.pid);
		this.#refusals.set(m.pid, { seq, after: m.after, body: m.body });
		if (this.#refusals.size > REFUSALS_KEPT)
			this.#refusals.delete(this.#refusals.keys().next().value!);
		this.#send({ type: 'refuse', game: m.game, pid: m.pid, reason, seq });
	}

	/** Appends the guest's proposal if it holds against the log and this side's own clock and page. */
	#admit({ pid, after, body }: Extract<GameMessage, { type: 'act' }>): string | null {
		const rules = this.#rules!;
		if (after > this.#log.length) return 'a proposal from the future';
		let admitted = body;
		switch (body.t) {
			case 'void':
				return 'a dispute is no act';
			case 'move':
				if (rules.clock && body.ply >= 2 && body.clockMs !== null)
					admitted = { ...body, clockMs: this.#bound(body.clockMs) };
				break;
			case 'flag':
				if (body.color === this.color && !this.#outOfTime(body))
					return 'this side’s clock had time left';
				break;
			case 'abandon':
				if (!this.#awayOnTurn(body)) return 'this side was here for its turn';
				break;
		}
		return this.#append('guest', admitted, pid, after);
	}

	/**
	 * Cuts the guest's reported time left to what the turn could have left it: no more than it
	 * had, and no more than this side saw pass while the two could hear each other, give or take
	 * the slack the network gets.
	 */
	#bound(reported: number): number {
		const rules = this.#rules!;
		const had = banked(this.#state!, rules, rules.colors.guest);
		const now = Date.now();
		const seen = now - this.#turnAt - within(this.#apart, this.#turnAt, now);
		const ceiling = Math.min(had, had - Math.max(0, seen - this.#slack));
		return Math.min(Math.max(0, reported), ceiling + (rules.clock?.incrementMs ?? 0));
	}

	/**
	 * Answers the guest's request for entries it may have missed, at most once a `SINCE_MS` and
	 * a few entries a message, and not again for what this run of the guest has had already: a
	 * guest that asks over and over gets no more than one that asks once.
	 */
	#onSince(m: Extract<GameMessage, { type: 'since' }>) {
		const log = this.#logOf(m.game);
		if (!log) return;
		const done = this.#answered.get(m.game);
		if (done && done.from <= m.seq && done.to >= log.length) return;
		const ask = (game: number, seq: number) =>
			this.#asked.set(game, Math.min(this.#asked.get(game) ?? Infinity, seq));
		ask(m.game, m.seq);
		// A guest a game behind needs all of this one too.
		if (m.game !== this.game) ask(this.game, 0);
		if (this.#answering !== undefined) return;
		const wait = Math.max(0, this.#answeredAt + SINCE_MS - Date.now());
		this.#answering = setTimeout(() => this.#answer(), wait);
	}

	#answer() {
		this.#answering = undefined;
		this.#answeredAt = Date.now();
		const asked = [...this.#asked].sort(([a], [b]) => a - b);
		this.#asked.clear();
		for (const [game, from] of asked) {
			const log = this.#logOf(game);
			if (!log) continue;
			for (let i = from; i < log.length; i += MAX_ENTRIES)
				this.#send({ type: 'entries', game, entries: log.slice(i, i + MAX_ENTRIES) });
			this.#answered.set(game, { from, to: log.length });
		}
	}

	#logOf(game: number): readonly Entry[] | null {
		if (game === this.game && this.#state) return this.#log;
		return this.#previous?.game === game ? this.#previous.log : null;
	}

	/**
	 * Answers the guest's dispute: with the void it asks for, when the log's rules allow it and,
	 * for a proposal of the guest's, this side refused it though the rules did not; with an
	 * overrule otherwise. A dispute already answered in the log is left alone.
	 */
	#onDispute(m: Extract<GameMessage, { type: 'dispute' }>) {
		const log = this.#logOf(m.game);
		if (!log) return;
		const { at, pid } = m;
		const body: Extract<Body, { t: 'void' }> = {
			t: 'void',
			at,
			...(pid === undefined ? {} : { pid })
		};
		if (log.some((e) => e.body.t === 'void' && e.body.at === at && e.body.pid === pid)) return;
		const overrule = () =>
			this.#send({
				type: 'overrule',
				game: m.game,
				at,
				...(pid === undefined ? {} : { pid }),
				seq: log.length
			});
		if (m.game !== this.game || this.#closed) return overrule();
		if (pid !== undefined) {
			const r = this.#refusals.get(pid);
			if (!r || this.#refusalFair({ pid, ...r, at: 0 })) return overrule();
		}
		if (this.#append('guest', body) !== null) overrule();
	}

	// The guest's side.

	#onRefuse(m: Extract<GameMessage, { type: 'refuse' }>) {
		if (m.game !== this.game) return;
		const proposal = this.#proposals.find((p) => p.pid === m.pid);
		if (!proposal) return;
		this.#proposals = this.#proposals.filter((p) => p !== proposal);
		const { pid, after, body, at } = proposal;
		this.#refused.push({ pid, after, body, at, seq: m.seq });
		if (this.#refused.length > REFUSED_KEPT) this.#refused.shift();
		this.#keep();
		this.#show();
		this.#settle();
	}

	#onOverrule(m: Extract<GameMessage, { type: 'overrule' }>) {
		const d = this.#dispute;
		if (m.game !== this.game || !d || d.at !== m.at || d.pid !== m.pid) return;
		this.#overrule = m;
		this.#settle();
	}

	#onEntry(game: number, entry: Entry) {
		if (game !== this.game || !this.#state || this.#closed) return;
		// An entry this side has stays as it was, whatever another copy of it says.
		if (this.#log[entry.seq]) return;
		const dispute = this.#dispute;
		// An entry the rules refused stays out of this side's log, and so does everything after it.
		if (dispute?.held && this.#log.length <= dispute.at) return;
		if (entry.seq > this.#log.length) return this.#askSince();
		const own =
			dispute !== null &&
			entry.body.t === 'void' &&
			entry.body.at === dispute.at &&
			entry.body.pid === dispute.pid;
		const failed = own ? null : this.#check(entry);
		const next = advance(this.#log, this.#state, entry, this.#rules!);
		// Once the log has ended the game, nothing it says changes how the game ended here.
		const over = this.#state.result !== null && !own;
		if (over && (typeof next === 'string' || failed !== null)) return;
		// An entry this side cannot even apply stays out, and the game stops here.
		if (typeof next === 'string') {
			const reason = `the other side sent ${next}`;
			return this.#disputeAt({ at: entry.seq, reason, firm: true, held: true });
		}
		const proposal =
			entry.by === 'guest' ? this.#proposals.find((p) => p.pid === entry.pid) : undefined;
		if (entry.by === 'guest') this.#proposals = this.#proposals.filter((p) => p !== proposal);
		this.#apply(entry, next, proposal?.at);
		if (own) this.#lift();
		if (failed !== null) {
			const disputed = { at: entry.seq, ...failed };
			// While a dispute stands, the next one waits for it to be lifted.
			if (this.#dispute) this.#later ??= disputed;
			// A check on time the log no longer lets this side dispute: the entry stands.
			else if (failed.firm || this.#voidRefused({ t: 'void', at: entry.seq }) === null)
				return this.#disputeAt(disputed);
		}
		this.#keep();
		this.#show();
		if (next.next) return this.#next();
		this.#settle();
		this.#rematchIfWished();
	}

	/** Sends the guest's wish for the next game once the log has ended this one beyond dispute. */
	#rematchIfWished() {
		if (!this.#wish || !this.#state?.result || this.#dispute) return;
		this.#wish = false;
		this.#act({ t: 'rematch' });
	}

	/**
	 * Whether the guest stands behind an entry beyond the rules: its own acts must be ones it
	 * proposed, the host's moves no longer than the turn allowed, and a claim against it borne
	 * out by its own clock or page. Null when it does; otherwise why not, and whether no honest
	 * host could have sent it.
	 */
	#check(entry: Entry): { readonly reason: string; readonly firm: boolean } | null {
		const rules = this.#rules!;
		const now = Date.now();
		const firm = (reason: string) => ({ reason, firm: true });
		const soft = (reason: string) => ({ reason, firm: false });
		if (entry.by === 'guest') {
			if (entry.body.t === 'void') return firm('a dispute this side never made');
			const proposal = this.#proposals.find((p) => p.pid === entry.pid);
			if (!proposal || proposal.after !== entry.after)
				return firm('an act of this side’s that it never proposed');
			const [mine, theirs] = [proposal.body, entry.body];
			if (mine.t !== 'move' || theirs.t !== 'move')
				return same(mine, theirs) ? null : firm('an act of this side’s changed on the way');
			if (!same({ ...mine, clockMs: null }, { ...theirs, clockMs: null }))
				return firm('a move of this side’s changed on the way');
			if (mine.clockMs === null || theirs.clockMs === null)
				return mine.clockMs === theirs.clockMs ? null : firm('a clock of this side’s changed');
			// The host may cut this side's time by what the network took beyond its slack: the
			// time the proposal took to come back, and how late the turn reached this side.
			const allowance = now - proposal.at + (this.#lag ?? this.#slack);
			return theirs.clockMs <= mine.clockMs && theirs.clockMs >= mine.clockMs - allowance
				? null
				: soft('a clock of this side’s cut by more than the network took');
		}
		const { body } = entry;
		const state = this.#state!;
		switch (body.t) {
			case 'move': {
				if (!rules.clock || body.ply < 2 || body.clockMs === null) return null;
				const had = banked(state, rules, rules.colors.host);
				const from = this.#ownTurnAt;
				const seen = now - from - within(this.#apart, from, now);
				const ceiling = had + rules.clock.incrementMs - Math.max(0, seen - this.#slack);
				return body.clockMs <= ceiling
					? null
					: soft('a move reporting more time than the turn left');
			}
			case 'flag':
				return body.color !== this.color || this.#outOfTime(body)
					? null
					: soft('a claim on this side’s time while its clock had time left');
			case 'abandon':
				return this.#awayOnTurn(body)
					? null
					: soft('a claim of abandonment while this side’s page was open');
			default:
				return null;
		}
	}

	/** Ends the game with an error on the guest's side and tells the host why. */
	#disputeAt(dispute: Dispute) {
		if (this.#dispute) return;
		this.#dispute = dispute;
		this.#overrule = null;
		this.error = dispute.reason;
		mark(this.#paused, true);
		this.#keep();
		this.#send(this.#disputeMessage(dispute));
		this.#show();
	}

	/** Takes the guest's dispute back: the log answered it, or the host's overrule stands. */
	#lift() {
		this.#dispute = null;
		this.#overrule = null;
		this.#voided = null;
		mark(this.#paused, false);
	}

	/**
	 * Settles what waited for the log to reach far enough: the host's overrule of this side's
	 * dispute, which stands only if the log's rules refuse the void, and the host's refusals,
	 * each disputed if the rules allowed what it refused. Then proposals left unanswered.
	 */
	#settle() {
		if (this.role !== 'guest' || !this.#state || this.#closed) return;
		const o = this.#overrule;
		const d = this.#dispute;
		if (o && d && this.#log.length >= o.seq) {
			this.#overrule = null;
			const body = { t: 'void', at: d.at, ...(d.pid === undefined ? {} : { pid: d.pid }) } as const;
			const refusal = d.pid === undefined ? undefined : this.#refused.find((r) => r.pid === d.pid);
			const fair =
				!d.firm &&
				(this.#voidRefused(body, o.seq) !== null || (!!refusal && this.#refusalFair(refusal)));
			if (fair) {
				this.#lift();
				this.error = null;
				const later = this.#later;
				this.#later = null;
				this.#keep();
				this.#show();
				this.#askSince();
				if (later && (later.firm || this.#voidRefused({ t: 'void', at: later.at }) === null))
					return this.#disputeAt(later);
			}
		}
		if (this.#dispute || this.#state.result) return;
		for (const r of this.#refused) {
			if (this.#judged.has(r.pid) || this.#log.length < r.seq) continue;
			this.#judged.add(r.pid);
			if (this.#refusalFair(r)) continue;
			const body = { t: 'void', at: r.seq, pid: r.pid } as const;
			if (this.#voidRefused(body) !== null) continue;
			const what = r.body.t === 'flag' || r.body.t === 'abandon' ? 'a claim' : 'an act';
			const reason = `${what} of this side’s refused though the rules allowed it`;
			return this.#disputeAt({ at: r.seq, pid: r.pid, reason });
		}
	}

	// Both sides.

	/**
	 * This side's own move at `spot`, still waiting on the host, or refused though the rules
	 * allowed it: either way made in time, whatever the host says.
	 */
	#movedAt(spot: Spot): { readonly body: Body; readonly at: number } | undefined {
		const at = ({ body }: { readonly body: Body }) =>
			body.t === 'move' && body.ply === spot.ply && body.takebacks === spot.takebacks;
		return (
			this.#proposals.find(at) ??
			this.#refused.find((r) => at(r) && this.#log.length >= r.seq && !this.#refusalFair(r))
		);
	}

	/**
	 * Whether this side's own time, as its own clock runs it, was out at `spot`: on the turn on
	 * the board in the log, give or take the grace a claim waits, or in the move this side made
	 * there before the claim reached it.
	 */
	#outOfTime(spot: Spot): boolean {
		const rules = this.#rules!;
		const state = this.#state!;
		if (!rules.clock || spot.ply !== state.moves.length || spot.takebacks !== state.takebacks)
			return false;
		if (moverAt(rules, spot.ply) !== this.color) return false;
		const moved = this.#movedAt(spot);
		const left =
			moved?.body.t === 'move'
				? (moved.body.clockMs ?? 0) - rules.clock.incrementMs
				: banked(state, rules, this.color) - (Date.now() - this.#ownTurnAt);
		return left <= this.#grace;
	}

	/**
	 * Whether this side's page was gone, closed or killed, for long enough of its turn at `spot`
	 * to lose it. Waiting on a turn with the page open is never abandonment, however the network
	 * fares, and the other side's absence never counts as this side's.
	 */
	#awayOnTurn(spot: Spot): boolean {
		const rules = this.#rules!;
		const state = this.#state!;
		if (spot.ply !== state.moves.length || spot.takebacks !== state.takebacks) return false;
		if (moverAt(rules, spot.ply) !== this.color) return false;
		const to = this.#movedAt(spot)?.at ?? Date.now();
		return within(this.#gone, this.#turnAt, to) >= this.#abandonMs - this.#grace;
	}

	#tick() {
		const now = Date.now();
		if (this.#playing && now - this.#aliveAt >= ALIVE_MS) this.#keep();
		if (this.role === 'guest' && this.#playing && !this.#dispute) this.#unanswered(now);
		const s = this.#playing;
		if (!s || s.phase.kind !== 'remote') {
			if (this.claims.flag || this.claims.abandon) this.claims = { flag: false, abandon: false };
			return;
		}
		const flag = canClaimFlag(s.remainingMs(s.remoteColor!), this.#grace);
		const abandon =
			!this.peerPresent && canClaimAbandon(this.#awaySince, s.turn.startedAt, now, this.#abandonMs);
		if (flag !== this.claims.flag || abandon !== this.claims.abandon)
			this.claims = { flag, abandon };
	}

	/** Disputes a proposal the host has left unanswered for long while the two could hear each other. */
	#unanswered(now: number) {
		const limit = this.#o.answerMs ?? ANSWER_MS;
		for (const p of this.#proposals) {
			if (now - p.at - within(this.#apart, p.at, now) < limit) continue;
			const body = { t: 'void', at: this.#log.length, pid: p.pid } as const;
			if (this.#voidRefused(body) !== null) continue;
			const reason = 'an act of this side’s the other side never answered';
			return this.#disputeAt({ at: this.#log.length, pid: p.pid, reason });
		}
	}

	/** Plays a move on this device. Refused while this side's takeback request waits. */
	move(uci: Uci): boolean {
		const s = this.#playing;
		if (!s || this.offers.takeback?.by === 'me') return false;
		return s.move(uci);
	}

	resign(): void {
		if (this.#playing) this.#act({ t: 'resign' });
	}

	abort(): void {
		if (this.#playing?.canAbort) this.#act({ t: 'abort' });
	}

	offerDraw(): void {
		if (!this.#playing) return;
		if (this.offers.draw?.by === 'peer') return this.answerDraw(true);
		if (!this.offers.draw) this.#act({ t: 'draw', ...this.#spot });
	}

	answerDraw(accept: boolean): void {
		const draw = this.#playing && this.#projection().draw;
		if (draw && draw.by !== this.role) this.#act({ t: 'answer', of: draw.seq, accept });
	}

	/** Whether this player's aids allow asking for a takeback, and there is a move to take back. */
	get canRequestTakeback(): boolean {
		const s = this.#playing;
		return !!s && !this.offers.takeback && s.takebackSize > 0;
	}

	requestTakeback(): void {
		const s = this.#playing;
		if (!s || !this.canRequestTakeback) return;
		const spot = this.#spot;
		this.#cancelled = null;
		this.#act({ t: 'takeback', ...spot, to: spot.ply - s.takebackSize });
	}

	/** Stops waiting for an answer. An acceptance already on its way still applies. */
	cancelTakeback(): void {
		const p = this.#projection();
		if (p.takeback?.by !== this.role) return;
		this.#cancelled = `${p.takebacks}:${p.takeback.ply}`;
		this.#show();
	}

	answerTakeback(accept: boolean): void {
		const takeback = this.#playing && this.#projection().takeback;
		if (takeback && takeback.by !== this.role) this.#act({ t: 'answer', of: takeback.seq, accept });
	}

	claimFlag(): void {
		const s = this.#playing;
		if (!s || !this.claims.flag) return;
		this.#act({ t: 'flag', ...this.#spot, color: s.remoteColor! });
	}

	claimAbandon(): void {
		if (this.#playing && this.claims.abandon) this.#act({ t: 'abandon', ...this.#spot });
	}

	/** Offers the next game with colours swapped, or accepts the other side's offer. */
	offerRematch(): void {
		if (this.session?.phase.kind !== 'over' || this.#closed) return;
		if (this.offers.rematch === 'peer') return this.answerRematch(true);
		if (!this.offers.rematch) this.#act({ t: 'rematch' });
	}

	answerRematch(accept: boolean): void {
		const rematch = this.#projection().rematch;
		if (!rematch || rematch.by === this.role) return;
		this.#act(accept ? { t: 'rematch' } : { t: 'answer', of: rematch.seq, accept: false });
	}

	/** Leaves the room. The game in progress stays saved and runs on for the other side. */
	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		clearInterval(this.#ticker);
		clearTimeout(this.#answering);
		for (const off of this.#off) off();
		this.session?.dispose();
		this.#link.close();
	}
}
