import { positionOf, replay, START_FEN } from '#lib/chess/position.ts';
import type { Color, Fen, Uci } from '#lib/chess/types.ts';
import {
	GameSession,
	type GameCopy,
	type PlayedMove,
	type SessionDeps,
	type Settlement
} from '#lib/game/session.svelte.ts';
import { newGameId, type GameRecord } from '#lib/store/index.ts';
import { canClaimAbandon, canClaimFlag, FLAG_GRACE_MS, ABANDON_MS } from './clock.ts';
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

/**
 * Where an offer or a request was made: the takebacks agreed before it and the moves on the
 * board. A takeback can bring the same number of moves back with other moves on the board, so
 * the takebacks keep an old offer from matching the new position.
 */
export interface Spot {
	readonly takebacks: number;
	readonly ply: number;
}

/** A takeback request of this side's, from its spot back to `to` moves. */
export interface Request extends Spot {
	readonly to: number;
}

const keyOf = ({ takebacks, ply }: Spot) => `${takebacks}:${ply}`;

/** How many of this side's moves a copy of the game keeps, and the request of this side's it answers. */
interface Keeps {
	readonly moves: number;
	readonly request: string | null;
}

/** This side's offers that an answer may still come for, as a reload keeps them. */
export interface Pending {
	readonly draws: readonly Spot[];
	/** Takeback requests, cancelled ones too. */
	readonly takebacks: readonly Request[];
	/** Whether this side offered the next game. */
	readonly rematch: boolean;
}

const NOTHING_PENDING: Pending = { draws: [], takebacks: [], rematch: false };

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
	/** This side's offers in that game that an answer may still come for. */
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

/** Orders two unfinished copies of a game: positive when `a` is further along, NaN when they disagree. */
function compareCopies(a: GameCopy, b: GameCopy): number {
	if (a.takebacks !== b.takebacks) return a.takebacks - b.takebacks;
	const n = Math.min(a.moves.length, b.moves.length);
	for (let i = 0; i < n; i++) if (a.moves[i] !== b.moves[i]) return NaN;
	return a.moves.length - b.moves.length;
}

const copyOf = ({ moves, clocks, takebacks, result }: GameCopy): GameCopy => ({
	moves: [...moves],
	clocks: [...clocks],
	takebacks,
	result: result && { ...result }
});

/** Whether two finished copies of a game ended alike: the same moves, takebacks and result. */
function sameEnding(a: GameCopy, b: GameCopy): boolean {
	return (
		a.takebacks === b.takebacks &&
		a.moves.length === b.moves.length &&
		a.moves.every((uci, i) => b.moves[i] === uci) &&
		a.result?.winner === b.result?.winner &&
		a.result?.termination === b.result?.termination
	);
}

/**
 * A match against a friend on another device: the lobby, then one game after another in the
 * same room, each rematch with colours swapped. The match turns local actions into messages
 * and messages into changes to the game, and checks every remote move with chessops through
 * the game session; anything impossible ends the game with an error.
 *
 * Offers stand until answered, or until the other side's next move: the other side answers an
 * offer before it moves, and the link keeps order, so an answer that comes later is no honest
 * one. An acceptance binds even when the side that offered has moved since: that move is
 * dropped, so both copies of the game end alike. The same holds for a claim, a resignation or
 * an abort that crosses a move. After any reconnect both sides send their copy of the game, and
 * the one further along (more agreed takebacks, then more moves) wins, but only as far as the
 * side behind agreed to it.
 *
 * Whichever way a game ends on one side, that side sends its finished copy once. A side still
 * playing takes it if it stands behind its ending. When both copies are finished and differ,
 * and each side stands behind the other's ending, the one with fewer moves wins, and on as many
 * moves the host's: both sides apply the same rule, so both keep the same game. A side that
 * refuses the other's ending, or finds a message impossible, sends a dispute, and the game ends
 * with an error on both sides, replacing any result.
 *
 * The other side's app is trusted with nothing it could not do through its own player: it may
 * end the game in its own loss, but a claim against this side is checked against this side's
 * clock, an acceptance counts only for an offer this side made, and its copy of the game never
 * changes this side's moves or clock.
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
	#awaySince: number | null = Date.now();
	/**
	 * When this side could not reach the other: its link down, or its page gone before a reload.
	 * The last span is open while it lasts.
	 */
	#gone: { readonly from: number; to: number | null }[];
	#closed = false;
	/**
	 * Where this side offered a draw in this game, while an answer may still come. An acceptance
	 * of any of them binds.
	 */
	#drawsOffered = new Map<string, Spot>();
	/** Where this side accepted the other side's draw offer. */
	#drawsAccepted = new Set<string>();
	/** This side's takeback requests in this game that may still be answered, cancelled ones too. */
	#takebacksAsked = new Map<string, Request>();
	/**
	 * Takebacks this side granted since the other side last moved, with the moves on the board
	 * before each: the other side may have ended the game before it heard of one.
	 */
	#granted = new Map<string, Request & { readonly moves: readonly Uci[] }>();
	/** This side's copy of the game as it sent it when the game ended. */
	#final: GameCopy | null = null;
	/** The other side's copy of the game once it ended there. */
	#theirs: GameCopy | null = null;
	#converging = false;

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
		this.#gone = [{ from: resume?.record?.updatedAt ?? Date.now(), to: null }];
		this.game = resume?.game ?? 0;
		if (resume?.record) {
			this.#begin(resume.game, resume.record);
			this.#restore(resume.pending ?? NOTHING_PENDING);
		}
		this.#off.push(
			this.lobbyStore.subscribe((state) => {
				this.lobby = state;
				this.#keep();
				this.#maybeStart();
			}),
			this.#link.on('message', (body) => this.#receive(body)),
			this.#link.on('session', ({ restarted }) => {
				this.lobbyStore.dispatch({ type: 'connected', restarted });
				this.#sync();
			}),
			this.#link.on('state', (state) => {
				const was = this.connection;
				this.connection = state;
				if (was === 'reconnecting' && (state === 'relayed' || state === 'direct')) this.#sync();
			}),
			this.#link.on('peer', (present) => {
				this.peerPresent = present;
				this.#awaySince = present ? null : (this.#awaySince ?? Date.now());
				this.#away(!present);
				this.#tick();
			})
		);
		this.connection = this.#link.state;
		this.peerPresent = this.#link.peerPresent;
		if (this.peerPresent) {
			this.#awaySince = null;
			this.#away(false);
		}
		this.#ticker = setInterval(() => this.#tick(), options.tickMs ?? 500);
	}

	/** Changes the terms or readiness in the lobby. */
	act(action: Exclude<LobbyAction, { type: 'connected' | 'received' }>): void {
		this.lobbyStore.dispatch(action);
	}

	get #moves(): number {
		return this.session?.record.moves.length ?? 0;
	}

	/** Where the game stands now, for an offer made or answered here. */
	get #spot(): Spot {
		return { takebacks: this.session?.record.takebacks ?? 0, ply: this.#moves };
	}

	get #playing(): GameSession | null {
		const s = this.session;
		return s && s.phase.kind !== 'over' && !this.#closed ? s : null;
	}

	#send(message: Message) {
		if (!this.#closed) this.#link.send(message);
	}

	#maybeStart() {
		const lock = this.lobby.lock;
		if (this.session || !lock?.hostColor) return;
		this.#begin(this.game, null);
	}

	#keep() {
		this.#o.keep?.({
			lobby: this.lobby,
			game: this.game,
			gameId: this.session?.record.id ?? null,
			pending: {
				draws: [...this.#drawsOffered.values()],
				takebacks: [...this.#takebacksAsked.values()],
				rematch: this.offers.rematch === 'me'
			}
		});
	}

	/** Takes up again the offers this side had made before the page reloaded. */
	#restore({ draws, takebacks, rematch }: Pending) {
		for (const spot of draws) this.#drawsOffered.set(keyOf(spot), spot);
		for (const request of takebacks) this.#takebacksAsked.set(keyOf(request), request);
		const here = keyOf(this.#spot);
		const draw = this.#drawsOffered.has(here) ? { by: 'me' as const, ply: this.#moves } : null;
		this.offers = { ...this.offers, draw, rematch: rematch ? 'me' : null };
		this.#keep();
	}

	/** Starts game `index`, or picks up `record` for it. */
	#begin(index: number, record: GameRecord | null) {
		const lock = this.lobby.lock!;
		const base = colorsOf(lock.hostColor!)[this.role];
		const color = index % 2 === 0 ? base : other(base);
		const game =
			record ??
			friendGame({
				color,
				me: this.#o.me.name,
				friend: this.lobby.peer?.name ?? 'Friend',
				terms: lock.terms,
				role: this.role
			});
		this.session?.dispose();
		this.game = index;
		this.color = color;
		this.offers = NO_OFFERS;
		this.error = null;
		this.#drawsOffered = new Map();
		this.#drawsAccepted = new Set();
		this.#takebacksAsked = new Map();
		this.#granted = new Map();
		this.#final = null;
		this.#theirs = null;
		const session = new GameSession(game, {
			...this.#o.deps,
			remote: {
				moved: (move) => this.#moved(move),
				flagged: () => this.#send({ type: 'flag', game: this.game, ply: this.#moves, color }),
				ended: () => this.#later(() => this.#ended())
			}
		});
		this.session = session;
		this.#keep();
		session.start();
		this.#tick();
	}

	#moved(move: PlayedMove) {
		const s = this.session!;
		this.#send({
			type: 'move',
			game: this.game,
			...move,
			takebacks: s.record.takebacks
		});
		// The position the other side's offers were made in is gone.
		const { draw, takeback } = this.offers;
		if (draw?.by === 'peer')
			this.#send({ type: 'drawAnswer', game: this.game, ply: draw.ply, accept: false });
		if (takeback?.by === 'peer')
			this.#send({
				type: 'takebackAnswer',
				game: this.game,
				ply: takeback.ply,
				to: takeback.to,
				accept: false
			});
		this.offers = {
			...this.offers,
			draw: draw?.by === 'peer' ? null : draw,
			takeback: takeback?.by === 'peer' ? null : takeback
		};
		// A move made after the other side ended the game answers its ending.
		if (this.#theirs) this.#later(() => this.#converge());
	}

	/** Runs `then` once the change in progress is done, on the game in play now. */
	#later(then: () => void) {
		const session = this.session;
		queueMicrotask(() => {
			if (this.session === session && !this.#closed) then();
		});
	}

	#receive(body: unknown) {
		const message = parseMessage(body);
		if (!message) return this.#fail('the other side sent an unreadable message');
		if (LOBBY_TYPES.has(message.type))
			return this.lobbyStore.dispatch({ type: 'received', message: message as LobbyMessage });
		this.#onGame(message as GameMessage);
	}

	/** Ends the game in play with an error on both sides. */
	#fail(detail: string) {
		if (!this.#playing) return;
		this.#dispute(detail);
	}

	/**
	 * Ends the game with an error on both sides, replacing any result it had. Each side drops
	 * its own moves past the other's, so the two copies keep the same moves.
	 */
	#dispute(detail: string) {
		const s = this.session;
		if (!s) return;
		this.error = detail;
		s.annul(Math.min(s.record.moves.length, this.#theirs?.moves.length ?? Infinity));
		this.#send({ type: 'dispute', game: this.game, ply: s.record.moves.length });
		this.#tick();
	}

	/**
	 * Ends the game as the other side's message says. A message this side cannot apply, as one
	 * about a position it never had, changes nothing: the other side's copy of the game follows
	 * every ending, and settles it.
	 */
	#settle(ply: number, settlement: Settlement) {
		const s = this.#playing;
		if (!s || ply > s.record.moves.length || !s.settle(ply, settlement)) return;
		this.offers = { ...this.offers, draw: null, takeback: null };
		this.#tick();
	}

	#onGame(m: GameMessage) {
		// The other side moved on to the next game: it took this side's offer of one.
		const ended = this.session?.phase.kind === 'over';
		if (m.game === this.game + 1 && ended && this.offers.rematch === 'me')
			this.#begin(this.game + 1, null);
		const s = this.session;
		if (!s || m.game !== this.game) return;
		this.#handle(s, m);
		this.#keep();
	}

	#handle(s: GameSession, m: GameMessage) {
		const remote = s.remoteColor!;
		const moves = s.record.moves.length;
		switch (m.type) {
			case 'move': {
				if (!this.#playing) return;
				if (m.takebacks !== s.record.takebacks || m.ply > moves) return this.#sync();
				if (m.ply < moves) {
					if (s.record.moves[m.ply] !== m.uci) this.#fail('the two games disagree on a move');
					return;
				}
				const result = s.receive(m.uci, m.clockMs);
				if (result === 'turn') return this.#fail('the other side moved out of turn');
				if (result === 'illegal') return this.#fail('the other side played an illegal move');
				// The other side answers an offer before its next move, and the link keeps order,
				// so whatever this side offered or asked at this ply or before has had its answer.
				this.#drawsOffered.clear();
				this.#takebacksAsked.clear();
				this.#granted.clear();
				const { draw, takeback } = this.offers;
				this.offers = {
					...this.offers,
					draw: draw?.by === 'peer' ? null : draw,
					takeback: takeback?.by === 'peer' ? null : takeback
				};
				return this.#tick();
			}
			case 'takeback': {
				const theirs = this.lobby.lock!.terms.aids[otherRole(this.role)];
				let last = -1;
				for (let i = moves - 1; i >= 0 && last < 0; i--) if (s.moverAt(i) === remote) last = i;
				const valid =
					!!this.#playing &&
					theirs.takebacks &&
					m.ply === moves &&
					m.to === last &&
					last >= moves - 2;
				if (!valid)
					return this.#send({
						type: 'takebackAnswer',
						game: m.game,
						ply: m.ply,
						to: m.to,
						accept: false
					});
				this.offers = { ...this.offers, takeback: { by: 'peer', ply: m.ply, to: m.to } };
				return;
			}
			case 'takebackAnswer': {
				const mine = this.offers.takeback;
				if (mine?.by === 'me' && mine.ply === m.ply)
					this.offers = { ...this.offers, takeback: null };
				// Only an answer to a request of this side's counts, and only for the moves it asked.
				const key = keyOf({ takebacks: s.record.takebacks, ply: m.ply });
				const asked = this.#takebacksAsked.get(key);
				if (asked?.to !== m.to) return;
				this.#takebacksAsked.delete(key);
				if (!m.accept || !this.#playing) return;
				// An acceptance binds even if this side gave up waiting for it and moved: the request
				// stands only until the other side moves, so every move since it is this side's own.
				s.takeBackTo(asked.to);
				return this.#tick();
			}
			case 'draw': {
				if (!this.#playing) return;
				if (m.ply !== moves)
					return this.#send({ type: 'drawAnswer', game: m.game, ply: m.ply, accept: false });
				// Two offers that cross are an agreement.
				if (this.#drawsOffered.has(keyOf(this.#spot)))
					return this.#settle(m.ply, { type: 'drawAgreed' });
				this.offers = { ...this.offers, draw: { by: 'peer', ply: m.ply } };
				return;
			}
			case 'drawAnswer': {
				const mine = this.offers.draw;
				if (mine?.by === 'me' && mine.ply === m.ply) this.offers = { ...this.offers, draw: null };
				// Only an answer to an offer of this side's counts.
				const key = keyOf({ takebacks: s.record.takebacks, ply: m.ply });
				if (!this.#drawsOffered.has(key)) return;
				if (!m.accept) return void this.#drawsOffered.delete(key);
				return this.#settle(m.ply, { type: 'drawAgreed' });
			}
			case 'resign':
				return this.#settle(m.ply, { type: 'resign', color: remote });
			case 'abort':
				if (m.ply >= 2) return this.#fail('the other side aborted a game under way');
				return this.#settle(m.ply, { type: 'abort' });
			case 'flag':
				// A claim on this side's time stands only if this side's own clock agrees.
				if (m.color === this.color && !this.#outOfTime(m.ply)) return;
				return this.#settle(m.ply, { type: 'timeout', color: m.color });
			case 'abandon':
				if (!this.#awayOnTurn(m.ply)) return;
				return this.#settle(m.ply, { type: 'abandoned', winner: remote });
			case 'rematch':
				if (s.phase.kind !== 'over') return;
				if (this.offers.rematch === 'me') return this.#begin(this.game + 1, null);
				this.offers = { ...this.offers, rematch: 'peer' };
				return;
			case 'rematchAnswer':
				if (this.offers.rematch !== 'me') return;
				if (m.accept) return this.#begin(this.game + 1, null);
				this.offers = { ...this.offers, rematch: null };
				return;
			case 'dispute':
				// Once both sides sent the same ending, neither has anything left to dispute.
				if (this.#final && this.#theirs && sameEnding(this.#final, this.#theirs)) return;
				this.error = 'the two sides could not agree how the game ended';
				s.annul(m.ply);
				return this.#tick();
			case 'sync':
				if (!m.result) return this.#reconcile(m);
				this.#theirs = copyOf(m);
				return this.#converge();
		}
	}

	/**
	 * Takes the other side's unfinished copy when it is further along, but only as far as this
	 * side agreed: a copy that rewrites moves without an agreement ends the game with an error.
	 * Neither side answers a copy it refuses, so the two never trade copies forever.
	 */
	#reconcile(theirs: GameCopy) {
		const s = this.#playing;
		if (!s) return;
		const order = compareCopies(theirs, s.record);
		if (Number.isNaN(order)) return this.#fail('the two games differ');
		if (order < 0) return this.#sync();
		if (order === 0) return;
		const kept = this.#kept(theirs);
		if (kept === null) return this.#fail('the two games differ');
		if (!s.adopt(theirs, kept.moves)) return this.#fail('the other side’s game is not a legal one');
		if (kept.request !== null) this.#takebacksAsked.delete(kept.request);
		this.offers = { ...this.offers, draw: null, takeback: null };
		this.#tick();
	}

	/** Sends this side's copy once its game ends, and settles it against the other side's. */
	#ended() {
		const s = this.session!;
		if (!this.#final) {
			this.#final = copyOf(s.record);
			this.#send({ type: 'sync', game: this.game, ...this.#final });
		}
		this.offers = { ...this.offers, draw: null, takeback: null };
		this.#converge();
	}

	/**
	 * Settles the game against the other side's finished copy, so that two honest sides end
	 * with the same saved game. While this side plays on, it takes that copy if it stands behind
	 * its ending, waits while a claim on its time may still come true on its own clock, and
	 * otherwise disputes it. Once both copies are finished and differ, and this side stands
	 * behind the other's ending, the ending at fewer moves wins, and on as many the host's: both
	 * sides apply the same rule and arrive at the same copy. Any ending a side refuses ends the
	 * game with an error on both.
	 */
	#converge() {
		const s = this.session;
		const theirs = this.#theirs;
		if (!s || !theirs?.result || this.#closed) return;
		if (theirs.result.termination === 'error') {
			if (this.#final && sameEnding(this.#final, theirs)) return;
			this.error ??= 'the two sides could not agree how the game ended';
			s.annul(theirs.moves.length);
			return this.#tick();
		}
		if (s.record.result?.termination === 'error') return;
		const verdict = this.#verdict(theirs);
		if (s.phase.kind !== 'over') {
			if (verdict === 'wait') return;
			if (verdict === null || !s.adopt(theirs, verdict.moves))
				return this.#dispute('the other side ended the game in a way this side does not accept');
			if (verdict.request !== null) this.#takebacksAsked.delete(verdict.request);
			return this.#tick();
		}
		if (!sameEnding(s.record, theirs)) {
			if (verdict === null || verdict === 'wait')
				return this.#dispute('the two sides ended the game differently');
			const fewer = theirs.moves.length - s.record.moves.length;
			const theirsWins = fewer < 0 || (fewer === 0 && this.role === 'guest');
			if (theirsWins && !s.rewrite(theirs, verdict.moves))
				return this.#dispute('the other side’s game is not a legal one');
		}
		this.#settleClocks(theirs);
	}

	/**
	 * Lowers the saved clocks to the lower of the two finished copies' wherever both copies
	 * share the moves up to that point. Each side bounds the other's reported time by what it
	 * saw pass, so the two copies' clocks may differ; both sides apply the same rule to the same
	 * two copies, so both keep the same clocks.
	 */
	#settleClocks(theirs: GameCopy) {
		const s = this.session!;
		const mine = this.#final ?? s.record;
		const { moves, clocks } = s.record;
		let shared = 0;
		while (
			shared < moves.length &&
			mine.moves[shared] === moves[shared] &&
			theirs.moves[shared] === moves[shared]
		)
			shared++;
		s.lowerClocks(
			clocks.map((ms, i) =>
				i < shared ? Math.min(mine.clocks[i] ?? ms, theirs.clocks[i] ?? ms) : ms
			)
		);
	}

	/**
	 * Whether this side stands behind the other side's finished copy: its result, and the moves
	 * it keeps of this side's. Null when it does not; 'wait' for a claim on this side's time that
	 * its own clock does not show yet, on the turn it is still playing.
	 */
	#verdict(theirs: GameCopy): Keeps | 'wait' | null {
		const kept = this.#kept(theirs);
		if (!kept) return null;
		const agreed = this.#agreedResult(theirs);
		return agreed === true ? kept : agreed === 'wait' ? 'wait' : null;
	}

	/**
	 * Whether this side stands behind the result of the other side's finished copy: one the
	 * board decides (the session checks it against the moves), a loss the other side owns up
	 * to, an abort before the second move, a draw this side offered or accepted at that point,
	 * or a claim against this side that its own clock or absence bears out. Once this side's
	 * game is over too, an ending with the same winner as its own differs only in how the game
	 * ended, and stands as well. 'wait' for a claim on this side's time that its clock does not
	 * show yet, on the turn it is still playing.
	 */
	#agreedResult({ result, moves, takebacks }: GameCopy): boolean | 'wait' {
		const s = this.session!;
		const me = this.color!;
		const own = s.record.result;
		if (own && result!.winner === own.winner) return true;
		const playing = s.phase.kind !== 'over';
		switch (result!.termination) {
			case 'checkmate':
			case 'stalemate':
			case 'insufficient':
			case 'threefold':
			case 'fifty-move':
				return true;
			case 'resignation':
				return result!.winner === me;
			case 'abandoned':
				if (result!.winner === me) return true;
				return playing && this.#awayOnTurn(moves.length);
			case 'timeout': {
				if (s.moverAt(moves.length) === me) {
					if (!playing) return false;
					if (this.#outOfTime(moves.length)) return true;
					return moves.length === s.record.moves.length ? 'wait' : false;
				}
				// Their own flag: they were to move, and this side wins if it has mating material.
				let fen: Fen;
				try {
					fen = replay(s.record.startFen, moves).at(-1)!;
				} catch {
					return false;
				}
				const canWin = !positionOf(fen).hasInsufficientMaterial(me);
				return result!.winner === (canWin ? me : null);
			}
			case 'aborted':
				return moves.length < 2;
			case 'agreement': {
				const key = keyOf({ takebacks, ply: moves.length });
				return this.#drawsOffered.has(key) || this.#drawsAccepted.has(key);
			}
			case 'error':
				return false;
		}
	}

	/**
	 * How many of this side's moves the other side's copy keeps, and the takeback request it
	 * answers, if any; null when it keeps too few. With as many takebacks as this side, it keeps
	 * every move but this side's own that crossed its result. With one more, it answers one of
	 * this side's takeback requests and keeps exactly the moves before it. With one fewer, it
	 * ended the game before it heard that this side granted its takeback: it keeps every move
	 * this side had before granting it, and adds only its own.
	 */
	#kept(theirs: GameCopy): Keeps | null {
		const s = this.session!;
		const mine = s.record;
		if (theirs.takebacks === mine.takebacks) {
			let common = 0;
			while (common < mine.moves.length && theirs.moves[common] === mine.moves[common]) common++;
			for (let i = common; i < mine.moves.length; i++) if (s.moverAt(i) !== this.color) return null;
			return { moves: common, request: null };
		}
		if (theirs.takebacks === mine.takebacks - 1) {
			for (const { takebacks, to, moves } of this.#granted.values()) {
				if (takebacks !== theirs.takebacks || mine.moves.length !== to) continue;
				if (moves.some((uci, i) => theirs.moves[i] !== uci)) continue;
				const added = theirs.moves.slice(moves.length).map((_, i) => s.moverAt(moves.length + i));
				if (added.every((color) => color === s.remoteColor)) return { moves: to, request: null };
			}
			return null;
		}
		if (theirs.takebacks !== mine.takebacks + 1) return null;
		for (const [key, { takebacks, to }] of this.#takebacksAsked) {
			if (takebacks !== mine.takebacks) continue;
			if (to > mine.moves.length || to > theirs.moves.length) continue;
			if (mine.moves.slice(0, to).every((uci, i) => theirs.moves[i] === uci))
				return { moves: to, request: key };
		}
		return null;
	}

	/**
	 * Whether this side's time, as its own clock runs it, was out when `ply` moves were on the
	 * board. A move this side made with time left beats a claim that crossed it. A turn still in
	 * progress is lost only at zero: a claim that comes a moment early is refused, and this
	 * side's own flag falls when its clock reaches zero.
	 */
	#outOfTime(ply: number): boolean {
		const s = this.session!;
		const tc = s.record.timeControl;
		const moves = s.record.moves.length;
		if (!tc || ply < 2 || ply > moves || s.moverAt(ply) !== this.color) return false;
		const left = ply === moves ? s.remainingMs(this.color) : s.record.clocks[ply]! - tc.incrementMs;
		return left !== null && left <= 0;
	}

	/** Opens or closes a span of this side's absence. */
	#away(gone: boolean) {
		const last = this.#gone.at(-1);
		const now = Date.now();
		if (gone && last?.to !== null) this.#gone.push({ from: now, to: null });
		else if (!gone && last && last.to === null) last.to = now;
		// Spans over before the turn on the board began no longer count.
		const since = this.session?.turn.startedAt ?? now;
		this.#gone = this.#gone.filter((span) => span.to === null || span.to >= since);
	}

	/**
	 * Whether this side's turn at `ply` moves is the one on the board, and this side spent long
	 * enough of it away to lose it: its link to the other side down, or its page gone. Waiting
	 * on a turn while connected is never abandonment.
	 */
	#awayOnTurn(ply: number): boolean {
		const s = this.session!;
		if (ply !== s.record.moves.length || s.moverAt(ply) !== this.color) return false;
		const now = Date.now();
		const start = s.turn.startedAt;
		let away = 0;
		for (const { from, to } of this.#gone) away += Math.max(0, (to ?? now) - Math.max(from, start));
		return away >= (this.#o.abandonMs ?? ABANDON_MS);
	}

	/** Sends this side's copy of the game, so a reconnect can reconcile the two. */
	#sync() {
		const s = this.session;
		if (!s) return;
		const { moves, clocks, takebacks, result } = s.record;
		this.#send({ type: 'sync', game: this.game, moves, clocks, takebacks, result });
	}

	#tick() {
		const s = this.#playing;
		if (!s || s.phase.kind !== 'remote') {
			if (this.claims.flag || this.claims.abandon) this.claims = { flag: false, abandon: false };
			return;
		}
		const flag = canClaimFlag(s.remainingMs(s.remoteColor!), this.#o.flagGraceMs ?? FLAG_GRACE_MS);
		const abandon =
			!this.peerPresent &&
			canClaimAbandon(
				this.#awaySince,
				s.turn.startedAt,
				Date.now(),
				this.#o.abandonMs ?? ABANDON_MS
			);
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
		const s = this.#playing;
		if (!s) return;
		const ply = this.#moves;
		if (s.settle(ply, { type: 'resign', color: this.color! }))
			this.#send({ type: 'resign', game: this.game, ply });
	}

	abort(): void {
		const s = this.#playing;
		if (!s?.canAbort) return;
		const ply = this.#moves;
		if (s.settle(ply, { type: 'abort' })) this.#send({ type: 'abort', game: this.game, ply });
	}

	offerDraw(): void {
		const s = this.#playing;
		if (!s || this.offers.draw) {
			if (this.offers.draw?.by === 'peer') this.answerDraw(true);
			return;
		}
		const spot = this.#spot;
		this.offers = { ...this.offers, draw: { by: 'me', ply: spot.ply } };
		this.#drawsOffered.set(keyOf(spot), spot);
		this.#keep();
		this.#send({ type: 'draw', game: this.game, ply: spot.ply });
	}

	answerDraw(accept: boolean): void {
		const offer = this.offers.draw;
		if (offer?.by !== 'peer') return;
		const agreed = accept && !!this.#playing && offer.ply === this.#moves;
		this.offers = { ...this.offers, draw: null };
		this.#send({ type: 'drawAnswer', game: this.game, ply: offer.ply, accept: agreed });
		if (!agreed) return;
		this.#drawsAccepted.add(keyOf(this.#spot));
		this.#settle(offer.ply, { type: 'drawAgreed' });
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
		const { ply } = spot;
		const to = ply - s.takebackSize;
		this.offers = { ...this.offers, takeback: { by: 'me', ply, to } };
		this.#takebacksAsked.set(keyOf(spot), { ...spot, to });
		this.#keep();
		this.#send({ type: 'takeback', game: this.game, ply, to });
	}

	/** Stops waiting for an answer. An acceptance already on its way still applies. */
	cancelTakeback(): void {
		if (this.offers.takeback?.by === 'me') this.offers = { ...this.offers, takeback: null };
	}

	answerTakeback(accept: boolean): void {
		const offer = this.offers.takeback;
		const s = this.#playing;
		if (offer?.by !== 'peer') return;
		const agreed = accept && !!s && offer.ply === this.#moves;
		this.offers = { ...this.offers, takeback: null };
		if (agreed) {
			const spot = this.#spot;
			this.#granted.set(keyOf(spot), { ...spot, to: offer.to, moves: [...s!.record.moves] });
		}
		this.#send({
			type: 'takebackAnswer',
			game: this.game,
			ply: offer.ply,
			to: offer.to,
			accept: agreed
		});
		if (agreed) s!.takeBackTo(offer.to);
	}

	claimFlag(): void {
		const s = this.#playing;
		if (!s || !this.claims.flag) return;
		const ply = this.#moves;
		const color = s.remoteColor!;
		if (s.settle(ply, { type: 'timeout', color }))
			this.#send({ type: 'flag', game: this.game, ply, color });
		this.#tick();
	}

	claimAbandon(): void {
		const s = this.#playing;
		if (!s || !this.claims.abandon) return;
		const ply = this.#moves;
		if (s.settle(ply, { type: 'abandoned', winner: this.color! }))
			this.#send({ type: 'abandon', game: this.game, ply });
		this.#tick();
	}

	/** Offers the next game with colours swapped, or accepts the other side's offer. */
	offerRematch(): void {
		if (this.session?.phase.kind !== 'over' || this.#closed) return;
		if (this.offers.rematch === 'peer') return this.answerRematch(true);
		if (this.offers.rematch) return;
		this.offers = { ...this.offers, rematch: 'me' };
		this.#keep();
		this.#send({ type: 'rematch', game: this.game });
	}

	answerRematch(accept: boolean): void {
		if (this.offers.rematch !== 'peer') return;
		this.#send({ type: 'rematchAnswer', game: this.game, accept });
		if (accept) this.#begin(this.game + 1, null);
		else this.offers = { ...this.offers, rematch: null };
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
