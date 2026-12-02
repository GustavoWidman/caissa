import { describe, expect, it } from 'vitest';
import { ASSIST_KEYS, type Assists } from '#lib/store/index.ts';
import { otherRole, type Role } from './crypto.ts';
import {
	draftOf,
	initLobby,
	isOpening,
	isReady,
	lobbyStore,
	phaseOf,
	reduceLobby,
	type LobbyAction,
	type LobbyState
} from './lobby.ts';
import { parseMessage, type LobbyMessage } from './protocol.ts';
import {
	NO_AIDS,
	aidsByColor,
	commitmentOf,
	openingTerms,
	termsHash,
	type Terms
} from './terms.ts';

const aids = (...on: (typeof ASSIST_KEYS)[number][]): Assists =>
	Object.fromEntries(ASSIST_KEYS.map((key) => [key, on.includes(key)])) as Assists;

/** Two lobbies with the messages in flight to each, delivered when a test says so. */
function duo(
	terms: Terms = openingTerms(),
	secrets = { host: 'host secret', guest: 'guest secret' }
) {
	const state: Record<Role, LobbyState> = {
		host: initLobby({
			role: 'host',
			me: { name: 'Ana', face: { hue: 1 } },
			app: '1.0.0',
			secret: secrets.host,
			terms
		}),
		guest: initLobby({
			role: 'guest',
			me: { name: 'Bo', face: {} },
			app: '1.0.0',
			secret: secrets.guest
		})
	};
	const inbox: Record<Role, LobbyMessage[]> = { host: [], guest: [] };
	const d = {
		state,
		inbox,
		act(role: Role, action: LobbyAction) {
			const next = reduceLobby(state[role], action);
			state[role] = next.state;
			// Every message goes through the wire format and the parser.
			for (const m of next.send)
				inbox[otherRole(role)].push(parseMessage(JSON.parse(JSON.stringify(m))) as LobbyMessage);
			return d;
		},
		deliver(role: Role, count = Infinity) {
			for (let i = 0; i < count && inbox[role].length; i++)
				d.act(role, { type: 'received', message: inbox[role].shift()! });
			return d;
		},
		flush() {
			while (inbox.host.length || inbox.guest.length) d.deliver('host').deliver('guest');
			return d;
		},
		connect() {
			return d
				.act('host', { type: 'connected', restarted: false })
				.act('guest', { type: 'connected', restarted: false })
				.flush();
		}
	};
	return d;
}

describe('lobby', () => {
	it('starts the guest on the host opening terms', () => {
		const d = duo(openingTerms(aids('coach')));
		expect(phaseOf(d.state.guest)).toBe('waiting');
		d.connect();
		expect(phaseOf(d.state.host)).toBe('agreeing');
		expect(phaseOf(d.state.guest)).toBe('agreeing');
		expect(d.state.guest.agreed).toEqual(d.state.host.agreed);
		expect(d.state.guest.peer).toEqual({ name: 'Ana', face: { hue: 1 } });
		expect(d.state.host.peer?.name).toBe('Bo');
	});

	it('lets the host change its opening terms outright until the guest hears them', () => {
		const d = duo();
		const coached = openingTerms(aids('coach'));
		expect(isOpening(d.state.host)).toBe(true);
		expect(isOpening(d.state.guest)).toBe(false);
		d.act('host', { type: 'setOpening', terms: coached });
		expect(d.state.host.agreed).toEqual({ rev: 0, terms: coached });
		expect(d.inbox.guest).toEqual([]);
		d.connect();
		expect(d.state.guest.agreed).toEqual({ rev: 0, terms: coached });
		expect(isOpening(d.state.host)).toBe(false);
		d.act('host', { type: 'setOpening', terms: openingTerms() });
		expect(d.state.host.agreed).toEqual({ rev: 0, terms: coached });
	});

	it('keeps the opening terms once the host has said hello, though no answer came yet', () => {
		const d = duo();
		d.act('host', { type: 'connected', restarted: false });
		d.act('host', { type: 'setOpening', terms: openingTerms(aids('coach')) });
		expect(d.state.host.agreed).toEqual({ rev: 0, terms: openingTerms() });
	});

	it('changes the terms only once the other side accepts', () => {
		const d = duo().connect();
		d.act('host', {
			type: 'setClock',
			clock: { initialMs: 300_000, incrementMs: 3_000 }
		}).flush();
		expect(d.state.host.agreed!.terms.clock).toBeNull();
		expect(d.state.guest.proposals.host?.terms.clock).toEqual({
			initialMs: 300_000,
			incrementMs: 3_000
		});
		d.act('guest', { type: 'accept' }).flush();
		for (const side of [d.state.host, d.state.guest]) {
			expect(side.agreed).toEqual({
				rev: 1,
				terms: {
					...openingTerms(),
					clock: { initialMs: 300_000, incrementMs: 3_000 }
				}
			});
			expect(side.proposals).toEqual({ host: null, guest: null });
		}
	});

	it('agrees on different aids for each player', () => {
		const d = duo().connect();
		d.act('host', {
			type: 'setAids',
			who: 'host',
			aids: aids('evalBar', 'coach')
		}).flush();
		d.act('guest', { type: 'accept' }).flush();
		const terms = d.state.guest.agreed!.terms;
		expect(terms.aids).toEqual({
			host: aids('evalBar', 'coach'),
			guest: NO_AIDS
		});
		expect(d.state.host.agreed).toEqual(d.state.guest.agreed);
		expect(aidsByColor(terms, 'black')).toEqual({
			white: NO_AIDS,
			black: aids('evalBar', 'coach')
		});
	});

	it("waits for a player's agreement before changing that player's aids", () => {
		const d = duo().connect();
		d.act('guest', {
			type: 'setAids',
			who: 'host',
			aids: aids('hints')
		}).flush();
		expect(d.state.host.agreed!.terms.aids.host).toEqual(NO_AIDS);
		expect(d.state.host.proposals.guest?.terms.aids.host).toEqual(aids('hints'));
		d.act('host', { type: 'decline' }).flush();
		expect(d.state.guest.proposals.guest).toBeNull();
		expect(d.state.guest.agreed!.terms.aids.host).toEqual(NO_AIDS);

		d.act('guest', {
			type: 'setAids',
			who: 'host',
			aids: aids('hints')
		}).flush();
		d.act('host', { type: 'accept' }).flush();
		expect(d.state.guest.agreed!.terms.aids).toEqual({
			host: aids('hints'),
			guest: NO_AIDS
		});
		expect(d.state.host.agreed).toEqual(d.state.guest.agreed);
	});

	it('sets the same aids for both players in one step', () => {
		const d = duo().connect();
		d.act('guest', {
			type: 'setAids',
			who: 'both',
			aids: aids('pinned', 'takebacks')
		});
		expect(d.inbox.host).toHaveLength(1);
		d.flush().act('host', { type: 'accept' }).flush();
		expect(d.state.host.agreed!.terms.aids).toEqual({
			host: aids('pinned', 'takebacks'),
			guest: aids('pinned', 'takebacks')
		});
	});

	it('gathers several edits into one outstanding proposal', () => {
		const d = duo().connect();
		d.act('host', { type: 'setHostColor', hostColor: 'white' });
		d.act('host', {
			type: 'setClock',
			clock: { initialMs: 60_000, incrementMs: 0 }
		});
		d.flush();
		expect(d.state.guest.proposals.host).toEqual({
			rev: 3,
			terms: {
				...openingTerms(),
				hostColor: 'white',
				clock: { initialMs: 60_000, incrementMs: 0 }
			}
		});
		expect(draftOf(d.state.host)).toEqual(d.state.guest.proposals.host!.terms);
		d.act('host', { type: 'withdraw' }).flush();
		expect(d.state.guest.proposals.host).toBeNull();
	});

	it('settles crossing acceptances on the same terms on both sides', () => {
		const d = duo().connect();
		d.act('host', { type: 'setHostColor', hostColor: 'white' });
		d.act('guest', { type: 'setHostColor', hostColor: 'black' });
		d.flush();
		expect(d.state.host.proposals.host!.rev).not.toBe(d.state.host.proposals.guest!.rev);
		d.act('host', { type: 'accept' });
		d.act('guest', { type: 'accept' });
		d.flush();
		expect(d.state.host.agreed).toEqual(d.state.guest.agreed);
		expect(d.state.host.agreed!.terms.hostColor).toBe('black');
	});

	it('locks when both are ready on the same revision and draws opposite colours', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' }).flush();
		expect(phaseOf(d.state.host)).toBe('agreeing');
		expect(isReady(d.state.guest, 'host')).toBe(true);
		d.act('guest', { type: 'ready' }).flush();
		expect(phaseOf(d.state.host)).toBe('locked');
		expect(phaseOf(d.state.guest)).toBe('locked');
		const { lock } = d.state.host;
		expect(d.state.guest.lock).toEqual(lock);
		expect(lock!.hash).toBe(termsHash(openingTerms()));
		expect(['white', 'black']).toContain(lock!.hostColor);
	});

	it('does not lock on readiness for different revisions', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' });
		d.act('guest', {
			type: 'setClock',
			clock: { initialMs: 60_000, incrementMs: 0 }
		}).flush();
		d.act('host', { type: 'accept' }).flush();
		d.act('guest', { type: 'ready' }).flush();
		expect(d.state.host.lock).toBeNull();
		expect(isReady(d.state.host, 'host')).toBe(false);
		d.act('host', { type: 'ready' }).flush();
		expect(d.state.guest.lock?.terms.clock).toEqual({
			initialMs: 60_000,
			incrementMs: 0
		});
	});

	it('holds a guest to the revision it said ready on when its change crosses the lock', () => {
		const d = duo().connect();
		d.act('host', {
			type: 'setClock',
			clock: { initialMs: 60_000, incrementMs: 0 }
		}).flush();
		d.act('host', { type: 'ready' });
		d.act('guest', { type: 'ready' });
		d.act('guest', { type: 'accept' });
		d.flush();
		expect(d.state.host.lock?.rev).toBe(0);
		expect(d.state.guest.lock).toEqual(d.state.host.lock);
		expect(d.state.guest.agreed!.rev).toBe(0);
		expect(d.state.host.rejected).toBe(1);
	});

	it('never starts terms the guest said unready on', () => {
		const d = duo().connect();
		d.act('guest', { type: 'ready' }).act('guest', { type: 'unready' }).flush();
		d.act('host', { type: 'ready' }).flush();
		expect(d.state.host.lock).toBeNull();
		const start = {
			type: 'start' as const,
			rev: 0,
			hash: termsHash(openingTerms()),
			secret: 'host secret'
		};
		d.act('guest', { type: 'received', message: start });
		expect(d.state.guest.lock).toBeNull();
		expect(d.state.guest.failure).toBeNull();
	});

	it('unlocks when the guest’s unready crosses the start, and locks again on its next ready', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' }).flush();
		d.act('guest', { type: 'ready' }).deliver('host');
		expect(phaseOf(d.state.host)).toBe('starting');
		d.act('guest', { type: 'unready' }).flush();
		expect(d.state.guest.lock).toBeNull();
		expect(d.state.host.lock).toBeNull();
		expect(phaseOf(d.state.host)).toBe('agreeing');
		expect(isReady(d.state.host, 'guest')).toBe(false);
		d.act('guest', { type: 'ready' }).flush();
		expect(phaseOf(d.state.host)).toBe('locked');
		expect(d.state.guest.lock).toEqual(d.state.host.lock);
	});

	it('holds the guest to the secret it committed to once the host revealed its own', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' }).flush();
		d.act('guest', { type: 'ready' }).deliver('host');
		d.act('guest', { type: 'unready' }).flush();
		const ready = {
			type: 'ready' as const,
			rev: 0,
			hash: termsHash(openingTerms()),
			commit: commitmentOf('a secret picked after seeing the host’s')
		};
		d.act('host', { type: 'received', message: ready });
		expect(d.state.host.lock).toBeNull();
		expect(d.state.host.failure).toEqual({
			kind: 'protocol',
			detail: 'the guest changed its secret'
		});
	});

	it('rejects every terms message after the lock', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' }).act('guest', { type: 'ready' }).flush();
		const locked = d.state.guest.lock;
		const send = (message: LobbyMessage) => d.act('guest', { type: 'received', message });
		send({
			type: 'propose',
			rev: 9,
			terms: { ...openingTerms(), hostColor: 'white' }
		});
		send({ type: 'accept', rev: 2 });
		send({
			type: 'ready',
			rev: 9,
			hash: 'a'.repeat(64),
			commit: 'b'.repeat(64)
		});
		send({ type: 'unready' });
		expect(d.state.guest.rejected).toBe(4);
		expect(d.state.guest.lock).toBe(locked);
		d.act('guest', { type: 'setHostColor', hostColor: 'white' });
		expect(d.inbox.host).toEqual([]);
	});

	it('gives each colour to the host about half the time, the same on both sides', () => {
		const colours = { white: 0, black: 0 };
		for (let i = 0; i < 64; i++) {
			const d = duo(openingTerms(), {
				host: `h${i}`,
				guest: `g${i}`
			}).connect();
			d.act('host', { type: 'ready' }).act('guest', { type: 'ready' }).flush();
			expect(d.state.guest.lock!.hostColor).toBe(d.state.host.lock!.hostColor);
			colours[d.state.host.lock!.hostColor!]++;
		}
		expect(colours.white).toBeGreaterThan(16);
		expect(colours.black).toBeGreaterThan(16);
	});

	it('keeps a fixed colour', () => {
		const d = duo({ ...openingTerms(), hostColor: 'black' }).connect();
		d.act('host', { type: 'ready' }).act('guest', { type: 'ready' }).flush();
		expect(d.state.guest.lock!.hostColor).toBe('black');
	});

	it('fails when a revealed secret does not match its commitment', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' }).act('guest', { type: 'ready' }).deliver('host');
		const start = d.inbox.guest.find((m) => m.type === 'start')!;
		d.inbox.guest = d.inbox.guest.filter((m) => m !== start);
		d.act('guest', {
			type: 'received',
			message: { ...start, secret: 'another secret' } as LobbyMessage
		});
		expect(phaseOf(d.state.guest)).toBe('failed');
		expect(d.state.guest.failure?.kind).toBe('protocol');
	});

	it('refuses a peer on another protocol version', () => {
		const d = duo();
		d.act('guest', {
			type: 'received',
			message: {
				type: 'hello',
				v: 2,
				app: '9',
				profile: { name: 'X', face: {} },
				agreed: null,
				ready: null
			}
		});
		expect(d.state.guest.failure).toEqual({ kind: 'version', peerVersion: 2 });
	});

	it('catches a guest up after it reloads', () => {
		const d = duo().connect();
		d.act('host', {
			type: 'setClock',
			clock: { initialMs: 60_000, incrementMs: 0 }
		}).flush();
		d.act('guest', { type: 'accept' }).flush();
		d.act('host', { type: 'ready' }).flush();
		d.state.guest = initLobby({
			role: 'guest',
			me: { name: 'Bo', face: {} },
			app: '1.0.0',
			secret: 'new'
		});
		d.act('host', { type: 'connected', restarted: true })
			.act('guest', { type: 'connected', restarted: false })
			.flush();
		expect(d.state.guest.agreed?.rev).toBe(1);
		expect(isReady(d.state.guest, 'host')).toBe(true);
		d.act('guest', { type: 'ready' }).flush();
		expect(d.state.guest.lock?.rev).toBe(1);
		expect(d.state.host.lock).toEqual(d.state.guest.lock);
	});
});

describe('lobby against a host that changes the terms under a ready guest', () => {
	const swapped: Terms = {
		...openingTerms(),
		aids: { host: aids('evalBar'), guest: NO_AIDS }
	};
	const hello = (rev: number, terms: Terms): LobbyMessage => ({
		type: 'hello',
		v: 1,
		app: '1.0.0',
		profile: { name: 'Ana', face: {} },
		agreed: { rev, terms },
		ready: { rev, hash: termsHash(terms), commit: commitmentOf('host secret') }
	});
	const start = (rev: number, terms: Terms) => ({
		type: 'start' as const,
		rev,
		hash: termsHash(terms),
		secret: 'host secret'
	});

	it('keeps its agreed terms when a hello brings others, and offers them as a proposal', () => {
		const d = duo().connect();
		d.act('guest', { type: 'ready' });
		for (const message of [hello(0, swapped), hello(7, swapped)])
			d.act('guest', { type: 'received', message });
		expect(d.state.guest.agreed).toEqual({ rev: 0, terms: openingTerms() });
		expect(d.state.guest.proposals.host).toEqual({ rev: 7, terms: swapped });
		expect(isReady(d.state.guest, 'guest')).toBe(true);
	});

	it('refuses a start on terms other than those it readied', () => {
		for (const message of [start(0, swapped), start(7, swapped)]) {
			const d = duo().connect();
			d.act('host', { type: 'ready' }).flush();
			d.act('guest', { type: 'ready' });
			d.act('guest', {
				type: 'received',
				message: hello(message.rev, swapped)
			});
			d.act('guest', { type: 'received', message });
			expect(d.state.guest.lock).toBeNull();
			expect(d.state.guest.failure).toEqual({
				kind: 'protocol',
				detail: 'the host started terms this side never readied'
			});
		}
	});

	it('drops readiness when the agreed terms change under the same revision', () => {
		const d = duo().connect();
		d.act('guest', { type: 'ready' });
		d.act('guest', { type: 'received', message: hello(0, swapped) });
		d.act('guest', { type: 'accept' });
		expect(d.state.guest.agreed).toEqual({ rev: 0, terms: swapped });
		expect(d.state.guest.ready.guest).toBeNull();
	});
});

describe('lobby across a reload between the lock and the start', () => {
	/** Reloads `role`'s page from the state it kept, losing whatever it had in flight. */
	function reload(d: ReturnType<typeof duo>, role: Role, kept: LobbyState) {
		d.state[role] = kept;
		d.inbox[otherRole(role)] = [];
		return d
			.act(role, { type: 'connected', restarted: true })
			.act(otherRole(role), { type: 'connected', restarted: true })
			.flush();
	}

	function locked(d: ReturnType<typeof duo>) {
		expect(d.state.host.lock?.hostColor).toBeTruthy();
		expect(d.state.guest.lock).toEqual(d.state.host.lock);
		expect(d.state.host.failure).toBeNull();
		expect(d.state.guest.failure).toBeNull();
	}

	it('starts when the host reloads before the guest hears its start', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' }).flush();
		d.act('guest', { type: 'ready' }).deliver('host');
		expect(phaseOf(d.state.host)).toBe('starting');
		locked(reload(d, 'host', d.state.host));
	});

	it('starts when the guest reloads before its start reaches the host', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' }).flush();
		d.act('guest', { type: 'ready' }).deliver('host').deliver('guest');
		expect(phaseOf(d.state.guest)).toBe('locked');
		expect(phaseOf(d.state.host)).toBe('starting');
		locked(reload(d, 'guest', d.state.guest));
	});

	it('starts when the guest reloads before the host’s start reaches it', () => {
		const d = duo().connect();
		d.act('host', { type: 'ready' }).flush();
		d.act('guest', { type: 'ready' });
		const kept = d.state.guest;
		d.deliver('host');
		locked(reload(d, 'guest', kept));
	});
});

describe('lobby store', () => {
	it('runs the reducer, sends its messages and tells subscribers', () => {
		const sent: LobbyMessage[] = [];
		const store = lobbyStore(
			initLobby({
				role: 'host',
				me: { name: 'Ana', face: {} },
				app: '1',
				secret: 's'
			}),
			(m) => void sent.push(m)
		);
		const seen: LobbyState[] = [];
		const stop = store.subscribe((s) => void seen.push(s));
		store.dispatch({ type: 'connected', restarted: false });
		store.dispatch({ type: 'ready' });
		stop();
		store.dispatch({ type: 'unready' });
		expect(sent.map((m) => m.type)).toEqual(['hello', 'ready', 'unready']);
		// The first state, the first hello, and ready.
		expect(seen).toHaveLength(3);
		expect(store.state.ready.host).toBeNull();
	});
});
