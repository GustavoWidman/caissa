import type { Color } from '#lib/chess/types.ts';
import type { Assists, TimeControl } from '#lib/store/index.ts';
import { otherRole, type Role } from './crypto.ts';
import {
	PROTOCOL_VERSION,
	type LobbyMessage,
	type Profile,
	type ReadyMark,
	type Revision
} from './protocol.ts';
import {
	commitmentOf,
	drawHostColor,
	openingTerms,
	sameTerms,
	termsHash,
	type Terms
} from './terms.ts';

/**
 * The lobby: both players agree on the terms before the first move.
 *
 * The agreed terms carry a revision number. Either side may propose new terms at a fresh
 * revision, the host's odd and the guest's even, and they become the agreed terms only when
 * the other side accepts them. Both sides keep every revision they have seen, and an
 * acceptance of an older revision than the agreed one changes nothing, so two crossing
 * acceptances settle on the same terms on both sides.
 *
 * A `hello` brings a peer's agreed terms. They become this side's only when it has none yet,
 * as a guest that has just opened the link; otherwise terms that differ wait as the peer's
 * proposal, for this side to accept.
 *
 * Ready names a revision and the hash of its terms, and any change to the agreed terms drops
 * it. The host decides the lock: when both sides are ready on the agreed revision, it sends
 * `start` with its secret, and the guest, which committed to the same revision and hash, locks
 * too and answers with its own. A guest whose change of terms crosses the lock is held to the
 * terms it said ready on, and to nothing else. A guest that says unready is held to nothing:
 * a start of the terms it withdrew is ignored, and the host, which hears the unready before the
 * guest's answer to its start, unlocks again. Both secrets decide a random colour; each side
 * committed to its secret in its `ready`, and once the host has revealed its secret against the
 * guest's commitment, the guest is held to that commitment for good.
 *
 * The reducer is pure: it returns the next state and the messages to send. The state is plain
 * data, and a page that keeps it and passes it back after a reload picks the lobby up where it
 * was, even between the lock and the start.
 */

export type LobbyFailure =
	| { readonly kind: 'version'; readonly peerVersion: number }
	| { readonly kind: 'protocol'; readonly detail: string };

export type { ReadyMark };

/** Terms this side said ready on, which the host may start. */
export interface Readied extends Revision {
	readonly hash: string;
}

export interface Lock {
	readonly rev: number;
	readonly terms: Terms;
	readonly hash: string;
	/** Null while the host waits for the guest's secret. */
	readonly hostColor: Color | null;
}

export interface LobbyState {
	readonly role: Role;
	readonly app: string;
	readonly me: Profile;
	readonly peer: Profile | null;
	readonly peerApp: string | null;
	/** Null for the guest until the host's hello arrives. */
	readonly agreed: Revision | null;
	/** Each side's outstanding proposal. */
	readonly proposals: Readonly<Record<Role, Revision | null>>;
	/** Every revision seen, by number. */
	readonly known: Readonly<Record<number, Terms>>;
	readonly lastRev: number;
	readonly ready: Readonly<Record<Role, ReadyMark | null>>;
	/** Every set of terms this side has said ready on and not withdrawn. */
	readonly readied: readonly Readied[];
	/** Terms this side said ready on, then unready: a start of them is ignored. */
	readonly withdrawn: readonly Readied[];
	/** For the host, the guest's commitment it revealed its secret against, which then stays fixed. */
	readonly pinned: string | null;
	/** This side's secret for the colour draw, revealed only in `start`. */
	readonly secret: string;
	readonly lock: Lock | null;
	readonly failure: LobbyFailure | null;
	/** Lobby messages that arrived after the lock and were refused. */
	readonly rejected: number;
	/**
	 * Whether this side has said hello to a run of the peer's app, which then knows its terms.
	 * Absent in a state kept before it was recorded, which counts as greeted.
	 */
	readonly greeted?: boolean;
}

export type LobbyPhase = 'waiting' | 'agreeing' | 'starting' | 'locked' | 'failed';

export type LobbyAction =
	/** The link reached a run of the peer's app; `restarted` when it is not the first. */
	| { readonly type: 'connected'; readonly restarted: boolean }
	| { readonly type: 'received'; readonly message: LobbyMessage }
	| { readonly type: 'propose'; readonly terms: Terms }
	/** Replaces the host's opening terms before the guest has heard them. */
	| { readonly type: 'setOpening'; readonly terms: Terms }
	| { readonly type: 'setHostColor'; readonly hostColor: Color | 'random' }
	| { readonly type: 'setClock'; readonly clock: TimeControl | null }
	/** Sets one player's aids, or both players' at once. */
	| { readonly type: 'setAids'; readonly who: Role | 'both'; readonly aids: Assists }
	| { readonly type: 'accept' }
	| { readonly type: 'decline' }
	/** Takes back this side's own proposal. */
	| { readonly type: 'withdraw' }
	| { readonly type: 'ready' }
	| { readonly type: 'unready' };

export interface Step {
	readonly state: LobbyState;
	readonly send: readonly LobbyMessage[];
}

export function initLobby(options: {
	readonly role: Role;
	readonly me: Profile;
	readonly app: string;
	/** Random text, revealed at the start for the colour draw. */
	readonly secret: string;
	/** The host's opening terms. */
	readonly terms?: Terms;
}): LobbyState {
	const host = options.role === 'host';
	const terms = options.terms ?? openingTerms();
	return {
		role: options.role,
		app: options.app,
		me: options.me,
		peer: null,
		peerApp: null,
		agreed: host ? { rev: 0, terms } : null,
		proposals: { host: null, guest: null },
		known: host ? { 0: terms } : {},
		lastRev: 0,
		ready: { host: null, guest: null },
		readied: [],
		withdrawn: [],
		pinned: null,
		secret: options.secret,
		lock: null,
		failure: null,
		rejected: 0,
		greeted: false
	};
}

/** Whether the host may still change its opening terms outright: no guest has heard them. */
export function isOpening(state: LobbyState): boolean {
	return (
		state.role === 'host' &&
		state.greeted === false &&
		!state.peer &&
		!state.lock &&
		state.lastRev === 0 &&
		!state.ready.host
	);
}

export function phaseOf(state: LobbyState): LobbyPhase {
	if (state.failure) return 'failed';
	if (state.lock) return state.lock.hostColor ? 'locked' : 'starting';
	return state.peer && state.agreed ? 'agreeing' : 'waiting';
}

/** The terms this side is editing: its own proposal, or else the agreed terms. */
export function draftOf(state: LobbyState): Terms | null {
	return state.proposals[state.role]?.terms ?? state.agreed?.terms ?? null;
}

/** Whether both sides' readiness is for the agreed revision, for the UI. */
export function isReady(state: LobbyState, role: Role): boolean {
	const mark = state.ready[role];
	return !!mark && mark.rev === state.agreed?.rev;
}

const parityOf = (role: Role) => (role === 'host' ? 1 : 0);
const ownerOf = (rev: number): Role => (rev % 2 === 1 ? 'host' : 'guest');

function nextRev(state: LobbyState): number {
	const n = state.lastRev + 1;
	return n % 2 === parityOf(state.role) ? n : n + 1;
}

const step = (state: LobbyState, ...send: LobbyMessage[]): Step => ({ state, send });

function fail(state: LobbyState, failure: LobbyFailure): Step {
	return step({ ...state, failure });
}

/** Learns a revision. */
function learn(state: LobbyState, { rev, terms }: Revision): LobbyState {
	return {
		...state,
		known: { ...state.known, [rev]: terms },
		lastRev: Math.max(state.lastRev, rev)
	};
}

/** Makes a revision the agreed one and forgets readiness for any other terms. */
function agree(state: LobbyState, revision: Revision): LobbyState {
	const hash = termsHash(revision.terms);
	const keep = (mark: ReadyMark | null) =>
		mark?.rev === revision.rev && mark.hash === hash ? mark : null;
	const drop = (p: Revision | null) => (p && p.rev <= revision.rev ? null : p);
	return {
		...learn(state, revision),
		agreed: revision,
		proposals: { host: drop(state.proposals.host), guest: drop(state.proposals.guest) },
		ready: { host: keep(state.ready.host), guest: keep(state.ready.guest) }
	};
}

function readyMark(state: LobbyState): ReadyMark | null {
	if (!state.agreed) return null;
	return {
		rev: state.agreed.rev,
		hash: termsHash(state.agreed.terms),
		commit: commitmentOf(state.secret)
	};
}

/** The host locks once both sides are ready on the agreed revision. */
function tryLock(prev: Step): Step {
	const { state } = prev;
	const { agreed, ready } = state;
	if (state.role !== 'host' || state.lock || !agreed) return prev;
	if (ready.host?.rev !== agreed.rev || ready.guest?.rev !== agreed.rev) return prev;
	const hash = termsHash(agreed.terms);
	if (ready.guest.hash !== hash)
		return fail(state, { kind: 'protocol', detail: `the terms of revision ${agreed.rev} differ` });
	if (state.pinned !== null && ready.guest.commit !== state.pinned)
		return fail(state, { kind: 'protocol', detail: 'the guest changed its secret' });
	const lock: Lock = { rev: agreed.rev, terms: agreed.terms, hash, hostColor: null };
	return step({ ...state, lock, pinned: ready.guest.commit }, ...prev.send, {
		type: 'start',
		rev: lock.rev,
		hash,
		secret: state.secret
	});
}

function propose(state: LobbyState, terms: Terms): Step {
	if (state.lock || !state.agreed) return step(state);
	const me = state.role;
	const own = state.proposals[me];
	if (sameTerms(terms, state.agreed.terms)) {
		if (!own) return step(state);
		return step(
			{ ...state, proposals: { ...state.proposals, [me]: null } },
			{ type: 'decline', rev: own.rev }
		);
	}
	if (own && sameTerms(own.terms, terms)) return step(state);
	const revision = { rev: nextRev(state), terms };
	return step(
		{ ...learn(state, revision), proposals: { ...state.proposals, [me]: revision } },
		{ type: 'propose', ...revision }
	);
}

function edit(state: LobbyState, change: (terms: Terms) => Terms): Step {
	const draft = draftOf(state);
	return draft ? propose(state, change(draft)) : step(state);
}

function receive(state: LobbyState, message: LobbyMessage): Step {
	const me = state.role;
	const peer = otherRole(me);
	if (message.type === 'hello') {
		if (message.v !== PROTOCOL_VERSION)
			return fail(state, { kind: 'version', peerVersion: message.v });
		let next: LobbyState = { ...state, peer: message.profile, peerApp: message.app };
		// The peer's readiness is what its current run says; once locked, its commitment stands.
		if (!state.lock) next = { ...next, ready: { ...next.ready, [peer]: message.ready } };
		const theirs = message.agreed;
		const mine = state.agreed;
		if (!theirs || state.lock) return tryLock(step(next));
		if (!mine) next = agree(next, theirs);
		else if (
			(theirs.rev > mine.rev ||
				(theirs.rev === mine.rev && !sameTerms(theirs.terms, mine.terms))) &&
			(next.proposals[peer]?.rev ?? -1) <= theirs.rev
		)
			// Terms this side never accepted, as after it reloaded: the peer's to propose.
			next = {
				...next,
				lastRev: Math.max(next.lastRev, theirs.rev),
				proposals: { ...next.proposals, [peer]: theirs }
			};
		return tryLock(step(next));
	}

	if (message.type === 'start') return started(state, message);
	// The guest withdrew before it heard the host's start, and so never answered it.
	if (message.type === 'unready' && me === 'host' && state.lock && !state.lock.hostColor)
		return step({ ...state, lock: null, ready: { ...state.ready, guest: null } });
	if (state.lock) return step({ ...state, rejected: state.rejected + 1 });

	switch (message.type) {
		case 'propose': {
			if (ownerOf(message.rev) !== peer || message.rev <= (state.agreed?.rev ?? -1))
				return step(state);
			const revision = { rev: message.rev, terms: message.terms };
			return step({
				...learn(state, revision),
				proposals: { ...state.proposals, [peer]: revision }
			});
		}
		case 'accept': {
			const terms = state.known[message.rev];
			if (ownerOf(message.rev) !== me || !terms) return step(state);
			if (state.agreed && message.rev <= state.agreed.rev) return step(state);
			return tryLock(step(agree(state, { rev: message.rev, terms })));
		}
		case 'decline': {
			const owner = ownerOf(message.rev);
			if (state.proposals[owner]?.rev !== message.rev) return step(state);
			return step({ ...state, proposals: { ...state.proposals, [owner]: null } });
		}
		case 'ready': {
			const { rev, hash, commit } = message;
			return tryLock(step({ ...state, ready: { ...state.ready, [peer]: { rev, hash, commit } } }));
		}
		case 'unready':
			return step({ ...state, ready: { ...state.ready, [peer]: null } });
	}
}

function started(state: LobbyState, message: Extract<LobbyMessage, { type: 'start' }>): Step {
	// A start repeated after a reconnect changes nothing.
	if (state.lock?.hostColor && state.lock.rev === message.rev) return step(state);
	const theirCommit = state.ready[otherRole(state.role)]?.commit;
	if (commitmentOf(message.secret) !== theirCommit)
		return fail(state, {
			kind: 'protocol',
			detail: 'the revealed secret does not match its commitment'
		});

	if (state.role === 'host') {
		const { lock } = state;
		if (lock?.hostColor) return step(state);
		if (!lock || message.rev !== lock.rev || message.hash !== lock.hash)
			return fail(state, { kind: 'protocol', detail: 'the guest started different terms' });
		const hostColor = drawHostColor(lock.terms, state.secret, message.secret);
		return step({ ...state, lock: { ...lock, hostColor } });
	}

	if (state.lock) {
		if (state.lock.rev === message.rev) return step(state);
		return fail(state, { kind: 'protocol', detail: 'the host started twice' });
	}
	const same = (r: Readied) => r.rev === message.rev && r.hash === message.hash;
	const readied = state.readied.find(same);
	// A start that crossed this side's unready: the host unlocks once the unready reaches it.
	if (!readied && state.withdrawn.some(same)) return step(state);
	if (!readied)
		return fail(state, {
			kind: 'protocol',
			detail: 'the host started terms this side never readied'
		});
	const { terms } = readied;
	const hostColor = drawHostColor(terms, message.secret, state.secret);
	const lock: Lock = { rev: message.rev, terms, hash: message.hash, hostColor };
	return step(
		{ ...state, agreed: { rev: message.rev, terms }, lock },
		{ type: 'start', rev: lock.rev, hash: lock.hash, secret: state.secret }
	);
}

export function reduceLobby(state: LobbyState, action: LobbyAction): Step {
	if (state.failure) return step(state);
	const me = state.role;
	const peer = otherRole(me);
	switch (action.type) {
		case 'connected': {
			// The peer's hello brings its readiness; its proposal it sends again.
			let next: LobbyState = state.greeted ? state : { ...state, greeted: true };
			if (action.restarted && !state.lock)
				next = { ...next, proposals: { ...next.proposals, [peer]: null } };
			const send: LobbyMessage[] = [
				{
					type: 'hello',
					v: PROTOCOL_VERSION,
					app: next.app,
					profile: next.me,
					agreed: next.agreed,
					ready: next.ready[me]
				}
			];
			const own = next.proposals[me];
			if (own && !next.lock) send.push({ type: 'propose', ...own });
			if (next.lock) {
				send.push({ type: 'start', rev: next.lock.rev, hash: next.lock.hash, secret: next.secret });
			}
			return step(next, ...send);
		}
		case 'received':
			return receive(state, action.message);
		case 'propose':
			return propose(state, action.terms);
		case 'setOpening': {
			if (!isOpening(state)) return step(state);
			const { terms } = action;
			return step({ ...state, agreed: { rev: 0, terms }, known: { 0: terms } });
		}
		case 'setHostColor':
			return edit(state, (t) => ({ ...t, hostColor: action.hostColor }));
		case 'setClock':
			return edit(state, (t) => ({ ...t, clock: action.clock }));
		case 'setAids':
			return edit(state, (t) => ({
				...t,
				aids: {
					host: action.who === 'guest' ? t.aids.host : action.aids,
					guest: action.who === 'host' ? t.aids.guest : action.aids
				}
			}));
		case 'accept': {
			const theirs = state.proposals[peer];
			if (state.lock || !theirs) return step(state);
			return tryLock(step(agree(state, theirs), { type: 'accept', rev: theirs.rev }));
		}
		case 'decline': {
			const theirs = state.proposals[peer];
			if (state.lock || !theirs) return step(state);
			return step(
				{ ...state, proposals: { ...state.proposals, [peer]: null } },
				{ type: 'decline', rev: theirs.rev }
			);
		}
		case 'withdraw': {
			const own = state.proposals[me];
			if (state.lock || !own) return step(state);
			return step(
				{ ...state, proposals: { ...state.proposals, [me]: null } },
				{ type: 'decline', rev: own.rev }
			);
		}
		case 'ready': {
			const mark = readyMark(state);
			if (state.lock || !mark) return step(state);
			if (state.ready[me]?.rev === mark.rev) return step(state);
			const readied = { ...state.agreed!, hash: mark.hash };
			const same = (r: Readied) => r.rev === mark.rev && r.hash === mark.hash;
			const known = state.readied.some(same);
			return tryLock(
				step(
					{
						...state,
						ready: { ...state.ready, [me]: mark },
						readied: known ? state.readied : [...state.readied, readied],
						withdrawn: state.withdrawn.filter((r) => !same(r))
					},
					{ type: 'ready', ...mark }
				)
			);
		}
		case 'unready': {
			const mark = state.ready[me];
			if (state.lock || !mark) return step(state);
			const same = (r: Readied) => r.rev === mark.rev && r.hash === mark.hash;
			return step(
				{
					...state,
					ready: { ...state.ready, [me]: null },
					readied: state.readied.filter((r) => !same(r)),
					withdrawn: [...state.withdrawn, ...state.readied.filter(same)]
				},
				{ type: 'unready' }
			);
		}
	}
}

/** The lobby behind Svelte's store contract, so a component can read it as `$lobby`. */
export interface LobbyStore {
	readonly state: LobbyState;
	subscribe(run: (state: LobbyState) => void): () => void;
	dispatch(action: LobbyAction): void;
}

export function lobbyStore(initial: LobbyState, send: (message: LobbyMessage) => void): LobbyStore {
	let state = initial;
	const subscribers = new Set<(state: LobbyState) => void>();
	return {
		get state() {
			return state;
		},
		subscribe(run) {
			subscribers.add(run);
			run(state);
			return () => void subscribers.delete(run);
		},
		dispatch(action) {
			const next = reduceLobby(state, action);
			const changed = next.state !== state;
			state = next.state;
			for (const message of next.send) send(message);
			if (changed) for (const run of [...subscribers]) run(state);
		}
	};
}
