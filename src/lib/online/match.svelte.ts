import { START_FEN } from '#lib/chess/position.ts';
import type { Color, Uci } from '#lib/chess/types.ts';
import {
	GameSession,
	REMOTE_LATENCY_MS,
	type PlayedMove,
	type SessionDeps
} from '#lib/game/session.svelte.ts';
import { newGameId, type GameRecord } from '#lib/store/index.ts';
import { randomBytes, toBase64Url } from './bytes.ts';
import { ABANDON_MS, FLAG_GRACE_MS, canClaimAbandon, canClaimFlag } from './clock.ts';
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

/**
 * What a side holds of the game in play beyond its saved record, which a reload must keep: the
 * game's log as far as it has it, and for the guest its proposals still unanswered and its
 * dispute of the game, if it made one. The host also keeps the previous game's log, which a
 * guest that missed its end still asks for.
 */
export interface Pending {
	readonly log: readonly Entry[];
	readonly proposals: readonly Proposal[];
	readonly previous: { readonly game: number; readonly log: readonly Entry[] } | null;
	readonly dispute: { readonly at: number; readonly reason: string } | null;
}

const NOTHING_PENDING: Pending = { log: [], proposals: [], previous: null, dispute: null };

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
}

/** A match to pick up again, as when the page reloads. */
export interface Resume {
	readonly lobby: LobbyState;
	readonly game: number;
	/** The latest saved copy of the game named by `Kept.gameId`. */
	readonly record: GameRecord | null;
	readonly pending?: Pending;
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
	/** Called with what to keep for a reload whenever it changes. */
	readonly keep?: (kept: Kept) => void;
	/** How often claims are reconsidered. */
	readonly tickMs?: number;
	/**
	 * How far past zero the other side's clock must run here before a claim, and how near zero
	 * this side's own clock must be for it to stand behind the other side's claim.
	 */
	readonly flagGraceMs?: number;
	readonly abandonMs?: number;
}

/** A finished or fresh game record against a friend, from this device's side. */
export function friendGame(options: {
	readonly color: Color;
	readonly me: string;
	readonly friend: string;
	readonly terms: Terms;
	readonly role: Role;
}): GameRecord {
	const { color, terms, role } = options;
	const now = Date.now();
	const mine = terms.aids[role];
	const theirs = terms.aids[otherRole(role)];
	const me = { kind: 'human', name: options.me } as const;
	const friend = { kind: 'friend', name: options.friend } as const;
	return {
		id: newGameId(),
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
 * a claim against the guest stands only if the guest's own clock or absences bear it out. An
 * entry that fails ends the game with an error on the guest's side, which tells the host with a
 * dispute; the host voids the game when the dispute is one it could have earned.
 *
 * The host checks the guest's proposals the same way, against its own clock and absences, and
 * refuses what fails; the game goes on.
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
	/** When the two sides could not hear each other: either one off the link. */
	readonly #apart: Span[] = [];

	#rules: Rules | null = null;
	/** The game's log, as far as this side has it. */
	#log: Entry[] = [];
	#state: GameState | null = null;
	#previous: Pending['previous'] = null;
	/** The guest's proposals the host has not answered. */
	#proposals: Proposal[] = [];
	/** The guest's dispute of an entry, which ended the game with an error on its side. */
	#dispute: Pending['dispute'] = null;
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
		// A page that reloads was away since it last saved the game.
		this.#down.push({ from: resume?.record?.updatedAt ?? Date.now(), to: null });
		this.#apart.push({ from: resume?.record?.updatedAt ?? Date.now(), to: null });
		this.game = resume?.game ?? 0;
		if (resume?.record) this.#begin(resume.game, resume.record, resume.pending ?? NOTHING_PENDING);
		this.#off.push(
			this.lobbyStore.subscribe((state) => {
				this.lobby = state;
				this.#keep();
				this.#maybeStart();
			}),
			this.#link.on('message', (body) => this.#receive(body)),
			this.#link.on('session', ({ restarted }) => {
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

	#send(message: Message) {
		if (!this.#closed) this.#link.send(message);
	}

	#maybeStart() {
		const lock = this.lobby.lock;
		if (this.session || !lock?.hostColor) return;
		this.#begin(this.game, null, NOTHING_PENDING);
	}

	#keep() {
		this.#o.keep?.({
			lobby: this.lobby,
			game: this.game,
			gameId: this.session?.record.id ?? null,
			pending: {
				log: [...this.#log],
				proposals: [...this.#proposals],
				previous: this.#previous,
				dispute: this.#dispute
			}
		});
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

	/** Starts game `index`, or picks up `record` for it with what was kept of its log. */
	#begin(index: number, record: GameRecord | null, pending: Pending) {
		const rules = this.#rulesFor(index);
		const color = rules.colors[this.role];
		const game =
			record ??
			friendGame({
				color,
				me: this.#o.me.name,
				friend: this.lobby.peer?.name ?? 'Friend',
				terms: this.lobby.lock!.terms,
				role: this.role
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
		this.#dispute = guest ? pending.dispute : null;
		this.#voided = null;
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
		this.#turnAt = record ? session.turn.startedAt : Date.now();
		this.#show();
		session.start();
		this.#keep();
		this.#tick();
		if (this.#state.next) this.#next();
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
		let state = initial(this.#rules!);
		for (const entry of this.#log.slice(0, at)) {
			const next = advance(this.#log.slice(0, entry.seq), state, entry, this.#rules!);
			if (typeof next === 'string') break;
			state = next;
		}
		this.#voided = { at, state };
		return state;
	}

	/** Makes the session and the offers show the game as it stands. */
	#show() {
		const s = this.session;
		if (!s || !this.#state) return;
		const p = this.#projection();
		s.follow(
			{ moves: p.moves, clocks: p.clocks, takebacks: p.takebacks, result: p.result },
			this.#turnAt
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

	/** Takes an entry into the log. */
	#apply(entry: Entry, next: GameState) {
		const before = this.#state!;
		const now = Date.now();
		this.#log.push(entry);
		this.#state = next;
		if (entry.body.t === 'void') this.error = this.#dispute?.reason ?? this.#voidReason();
		if (next.moves.length === before.moves.length && next.takebacks === before.takebacks) return;
		this.#turnAt = now;
		const rules = this.#rules!;
		const inc = rules.clock?.incrementMs ?? 0;
		if (next.takebacks > before.takebacks && rules.clock) {
			// The turn taken back to resumes with the time it had already used.
			const index = next.moves.length;
			const after = before.clocks[index];
			if (index >= 2 && after !== undefined) {
				const color = moverAt(rules, index);
				this.#turnAt = now - Math.max(0, banked(next, rules, color) + inc - after);
			}
		} else if (entry.by === 'host' && this.role === 'guest' && entry.body.t === 'move') {
			// The host's move may have reached this side late because this side was off the link:
			// that time was this side's turn too, but never more of it than the host's report leaves.
			const host = rules.colors.host;
			const spent =
				rules.clock && entry.body.clockMs !== null
					? Math.max(0, banked(before, rules, host) + inc - entry.body.clockMs)
					: 0;
			const reported = this.#turnAt + spent;
			const away = now - within(this.#down, this.#turnAt, now);
			this.#turnAt = Math.min(now, Math.max(reported, away));
		}
	}

	#receive(body: unknown) {
		const message = parseMessage(body);
		if (!message) {
			if (this.role === 'guest' && this.#playing && !this.#dispute)
				this.#disputeAt(this.#log.length, 'the other side sent an unreadable message');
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
			if (m.type === 'entry') this.#onEntry(m);
			else if (m.type === 'refuse') this.#onRefuse(m);
		}
	}

	/** The guest asks for what it may have missed and sends again what it has not heard back about. */
	#catchUp() {
		if (this.role !== 'guest' || !this.session) return;
		this.#send({ type: 'since', game: this.game, seq: this.#log.length });
		for (const { pid, after, body } of this.#proposals)
			this.#send({ type: 'act', game: this.game, pid, after, body });
		if (this.#dispute) this.#send({ type: 'dispute', game: this.game, ...this.#dispute });
	}

	// The host's side.

	#onAct(m: Extract<GameMessage, { type: 'act' }>) {
		const previous = this.#previous;
		if (previous && m.game === previous.game) {
			// An act sent again after its game ended: answered already, or now too late.
			if (!previous.log.some((e) => e.pid === m.pid))
				this.#send({ type: 'refuse', game: m.game, pid: m.pid, reason: 'the game is over' });
			return;
		}
		if (m.game !== this.game || !this.#state || this.#closed) return;
		if (this.#log.some((e) => e.pid === m.pid)) return;
		const reason = this.#admit(m);
		if (reason !== null) this.#send({ type: 'refuse', game: m.game, pid: m.pid, reason });
	}

	/** Appends the guest's proposal if it holds against the log and this side's own clock and absences. */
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
	 * `REMOTE_LATENCY_MS`.
	 */
	#bound(reported: number): number {
		const rules = this.#rules!;
		const had = banked(this.#state!, rules, rules.colors.guest);
		const now = Date.now();
		const seen = now - this.#turnAt - within(this.#apart, this.#turnAt, now);
		const ceiling = Math.min(had, had - Math.max(0, seen - REMOTE_LATENCY_MS));
		return Math.min(Math.max(0, reported), ceiling + (rules.clock?.incrementMs ?? 0));
	}

	#onSince(m: Extract<GameMessage, { type: 'since' }>) {
		const sends: [number, readonly Entry[]][] = [];
		if (m.game === this.game) sends.push([this.game, this.#log.slice(m.seq)]);
		else if (this.#previous?.game === m.game)
			sends.push([m.game, this.#previous.log.slice(m.seq)], [this.game, this.#log]);
		for (const [game, entries] of sends)
			for (const entry of entries) this.#send({ type: 'entry', game, entry });
	}

	#onDispute(m: Extract<GameMessage, { type: 'dispute' }>) {
		if (m.game !== this.game || !this.#state) return;
		this.#append('guest', { t: 'void', at: m.at });
	}

	// The guest's side.

	#onRefuse(m: Extract<GameMessage, { type: 'refuse' }>) {
		if (m.game !== this.game) return;
		const before = this.#proposals.length;
		this.#proposals = this.#proposals.filter((p) => p.pid !== m.pid);
		if (this.#proposals.length === before) return;
		this.#keep();
		this.#show();
	}

	#onEntry(m: Extract<GameMessage, { type: 'entry' }>) {
		if (m.game !== this.game || !this.#state || this.#closed) return;
		const { entry } = m;
		// An entry this side has stays as it was, whatever another copy of it says.
		if (this.#log[entry.seq]) return;
		const dispute = this.#dispute;
		// An entry this side refused stays out of its log, and so does everything after it.
		if (dispute && this.#log.length <= dispute.at) return;
		if (entry.seq > this.#log.length) {
			if (!dispute) this.#send({ type: 'since', game: this.game, seq: this.#log.length });
			return;
		}
		const own = dispute && entry.body.t === 'void' && entry.body.at === dispute.at;
		const reason = own ? null : this.#check(entry);
		const next = advance(this.#log, this.#state, entry, this.#rules!);
		// Once the log has ended the game, nothing it says changes how the game ended here.
		const over = this.#state.result !== null && !own;
		if (over && (typeof next === 'string' || reason !== null)) return;
		// An entry this side cannot even apply stays out, and the game stops here.
		if (typeof next === 'string') return this.#disputeAt(entry.seq, `the other side sent ${next}`);
		if (entry.by === 'guest') this.#proposals = this.#proposals.filter((p) => p.pid !== entry.pid);
		this.#apply(entry, next);
		if (own) {
			this.#dispute = null;
			this.#voided = null;
		}
		if (reason !== null) return this.#disputeAt(entry.seq, reason);
		this.#keep();
		this.#show();
		if (next.next) this.#next();
		else this.#rematchIfWished();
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
	 * out by its own clock or absences. Null when it does; otherwise why not.
	 */
	#check(entry: Entry): string | null {
		const rules = this.#rules!;
		const now = Date.now();
		if (entry.by === 'guest') {
			if (entry.body.t === 'void') return 'a dispute this side never made';
			const proposal = this.#proposals.find((p) => p.pid === entry.pid);
			if (!proposal || proposal.after !== entry.after)
				return 'an act of this side’s that it never proposed';
			const [mine, theirs] = [proposal.body, entry.body];
			if (mine.t !== 'move' || theirs.t !== 'move')
				return same(mine, theirs) ? null : 'an act of this side’s changed on the way';
			if (!same({ ...mine, clockMs: null }, { ...theirs, clockMs: null }))
				return 'a move of this side’s changed on the way';
			if (mine.clockMs === null || theirs.clockMs === null)
				return mine.clockMs === theirs.clockMs ? null : 'a clock of this side’s changed';
			// The host may cut this side's time by what the network took beyond the allowance,
			// which this side sees as the time the proposal took to come back.
			const allowance = now - proposal.at + REMOTE_LATENCY_MS;
			return theirs.clockMs <= mine.clockMs && theirs.clockMs >= mine.clockMs - allowance
				? null
				: 'a clock of this side’s cut by more than the network took';
		}
		if (this.#dispute) return null;
		const { body } = entry;
		const state = this.#state!;
		switch (body.t) {
			case 'move': {
				if (!rules.clock || body.ply < 2 || body.clockMs === null) return null;
				const had = banked(state, rules, rules.colors.host);
				const seen = now - this.#turnAt - within(this.#apart, this.#turnAt, now);
				const ceiling = had + rules.clock.incrementMs - Math.max(0, seen - REMOTE_LATENCY_MS);
				return body.clockMs <= ceiling ? null : 'a move reporting more time than the turn left';
			}
			case 'flag':
				return body.color !== this.color || this.#outOfTime(body)
					? null
					: 'a claim on this side’s time while its clock had time left';
			case 'abandon':
				return this.#awayOnTurn(body) ? null : 'a claim of abandonment while this side was here';
			default:
				return null;
		}
	}

	/** Ends the game with an error on the guest's side and tells the host why. */
	#disputeAt(at: number, reason: string) {
		if (this.#dispute) return;
		this.#dispute = { at, reason };
		this.error = reason;
		this.#keep();
		this.#send({ type: 'dispute', game: this.game, at, reason });
		this.#show();
	}

	// Both sides.

	/** This side's own move at `spot`, still waiting on the host. */
	#movedAt(spot: Spot): Proposal | undefined {
		return this.#proposals.find(
			({ body }) => body.t === 'move' && body.ply === spot.ply && body.takebacks === spot.takebacks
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
				: banked(state, rules, this.color) - (Date.now() - this.#turnAt);
		return left <= this.#grace;
	}

	/**
	 * Whether this side spent long enough of its turn at `spot` off the link, or with its page
	 * gone, to lose it. Waiting on a turn while connected is never abandonment, and the other
	 * side's absence never counts as this side's.
	 */
	#awayOnTurn(spot: Spot): boolean {
		const rules = this.#rules!;
		const state = this.#state!;
		if (spot.ply !== state.moves.length || spot.takebacks !== state.takebacks) return false;
		if (moverAt(rules, spot.ply) !== this.color) return false;
		const to = this.#movedAt(spot)?.at ?? Date.now();
		return within(this.#down, this.#turnAt, to) >= this.#abandonMs - this.#grace;
	}

	#tick() {
		const s = this.#playing;
		if (!s || s.phase.kind !== 'remote') {
			if (this.claims.flag || this.claims.abandon) this.claims = { flag: false, abandon: false };
			return;
		}
		const flag = canClaimFlag(s.remainingMs(s.remoteColor!), this.#grace);
		const abandon =
			!this.peerPresent &&
			canClaimAbandon(this.#awaySince, s.turn.startedAt, Date.now(), this.#abandonMs);
		if (flag !== this.claims.flag || abandon !== this.claims.abandon)
			this.claims = { flag, abandon };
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
		for (const off of this.#off) off();
		this.session?.dispose();
		this.#link.close();
	}
}
