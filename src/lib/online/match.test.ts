import { afterEach, describe, expect, it } from 'vitest';
import type { OpeningBook } from '#lib/chess/openings.ts';
import { legalMoves, turnOf } from '#lib/chess/position.ts';
import type { Evaluation, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { LiveState, SessionDeps } from '#lib/game/session.svelte.ts';
import { mulberry32 } from '#lib/random.ts';
import type { GameRecord } from '#lib/store/index.ts';
import { createCipher, newInvite, type Invite, type Role } from './crypto.ts';
import { Link } from './link.ts';
import { OnlineMatch, type Kept, type MatchOptions } from './match.svelte.ts';
import type { Message } from './protocol.ts';
import { MemoryDirect, MemoryRelay, type Faults } from './testing.ts';
import { NO_AIDS, openingTerms, type Terms } from './terms.ts';

const flat: Engine = {
	async search({ fen }) {
		const lines = legalMoves(fen)
			.slice(0, 2)
			.map((uci) => ({ score: { kind: 'cp', cp: 0 } as const, pv: [uci], depth: 12 }));
		return { fen, depth: 12, score: { kind: 'cp', cp: 0 }, lines } satisfies Evaluation;
	},
	newGame: async () => undefined,
	dispose: () => undefined
};

const NO_BOOK: OpeningBook = {
	opening: () => undefined,
	isBook: () => false,
	continuations: () => []
};

function deps(saved: GameRecord[]): Omit<SessionDeps, 'remote'> {
	const live = new Map<string, LiveState>();
	return {
		save: (game) => void saved.push(structuredClone(game)),
		startEngine: async () => flat,
		book: async () => NO_BOOK,
		random: mulberry32(3),
		sound: () => undefined,
		live: {
			get: (id) => live.get(id),
			set: (id, state) => void live.set(id, state),
			clear: (id) => void live.delete(id)
		}
	};
}

const open: (OnlineMatch | Link)[] = [];

afterEach(() => {
	for (const thing of open.splice(0)) thing.close();
});

async function until(test: () => boolean, ms = 5000): Promise<void> {
	const end = Date.now() + ms;
	while (!test()) {
		if (Date.now() > end) throw new Error('timed out');
		await new Promise((r) => setTimeout(r, 5));
	}
}

interface Player {
	match: OnlineMatch;
	link: Link;
	saved: GameRecord[];
	/** Stops the match hearing the other side, so that this side's link speaks only as a test says. */
	mute(): void;
}

async function player(
	invite: Invite,
	role: Role,
	relay: MemoryRelay,
	direct: MemoryDirect | undefined,
	extra: Partial<MatchOptions> = {},
	instance?: string
): Promise<Player> {
	const link = new Link({
		cipher: await createCipher({ invite, role }),
		relay: relay.end(role),
		direct: direct?.connector(role),
		retransmitMs: 40,
		instance
	});
	const saved: GameRecord[] = [];
	let heard = true;
	const on = link.on.bind(link);
	link.on = ((event, handler) =>
		on(event, ((...args: never[]) => {
			if (heard || event !== 'message') (handler as (...a: never[]) => void)(...args);
		}) as never)) as Link['on'];
	const match = new OnlineMatch({
		link,
		role,
		me: { name: role === 'host' ? 'Ana' : 'Bo', face: {} },
		app: 'test',
		deps: deps(saved),
		secret: `${role} secret`,
		tickMs: 10,
		flagGraceMs: 100,
		abandonMs: 300,
		...extra
	});
	open.push(match, link);
	return { match, link, saved, mute: () => void (heard = false) };
}

async function setup({
	terms = openingTerms(),
	seed = 1,
	direct = false,
	keep
}: { terms?: Terms; seed?: number; direct?: boolean; keep?: MatchOptions['keep'] } = {}) {
	const invite = newInvite();
	const random = mulberry32(seed);
	const relay = new MemoryRelay(random);
	const dc = direct ? new MemoryDirect(random) : undefined;
	const host = await player(invite, 'host', relay, dc, { terms, keep });
	const guest = await player(invite, 'guest', relay, dc);
	relay.connect();
	await until(() => guest.match.lobby.agreed !== null && host.match.lobby.peer !== null);
	return { invite, relay, direct: dc, host, guest };
}

/** Readies both sides and returns them as White and Black. */
async function start(host: Player, guest: Player) {
	host.match.act({ type: 'ready' });
	guest.match.act({ type: 'ready' });
	await until(() => !!host.match.session && !!guest.match.session);
	return host.match.color === 'white'
		? { white: host, black: guest }
		: { white: guest, black: host };
}

/** Plays the moves in turn, each on the device of the side to move, waiting for it to land. */
async function play(white: Player, black: Player, moves: string[]) {
	for (const uci of moves) {
		const fen = white.match.session!.liveFen;
		const [mover, other] = turnOf(fen) === 'white' ? [white, black] : [black, white];
		const before = other.match.session!.record.moves.length;
		await until(() => mover.match.session!.record.moves.length === before);
		expect(mover.match.move(uci as Uci)).toBe(true);
		await until(() => other.match.session!.record.moves.length === before + 1, 10_000);
	}
}

const FOOLS_MATE = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
const RUY_LOPEZ = [
	'e2e4',
	'e7e5',
	'g1f3',
	'b8c6',
	'f1b5',
	'a7a6',
	'b5a4',
	'g8f6',
	'e1g1',
	'f8e7',
	'f1e1',
	'b7b5',
	'a4b3',
	'd7d6',
	'c2c3',
	'e8g8',
	'h2h3',
	'c6a5',
	'b3c2',
	'c7c5'
];

const aids = (...on: string[]) =>
	Object.fromEntries(Object.keys(NO_AIDS).map((k) => [k, on.includes(k)])) as typeof NO_AIDS;

describe('an online match', () => {
	it('starts both sides on opposite colours, each with its own player’s aids', async () => {
		const terms: Terms = {
			hostColor: 'white',
			clock: { initialMs: 300_000, incrementMs: 2_000 },
			aids: { host: aids('coach', 'evalBar'), guest: NO_AIDS }
		};
		const { host, guest } = await setup({ terms });
		const { white, black } = await start(host, guest);
		expect(white).toBe(host);
		for (const p of [host, guest]) {
			const record = p.match.session!.record;
			expect(record.timeControl).toEqual(terms.clock);
			expect(record.aids).toEqual({ white: aids('coach', 'evalBar'), black: NO_AIDS });
		}
		expect(host.match.session!.active.coach).toBe(true);
		expect(guest.match.session!.active).toEqual(NO_AIDS);
		expect(host.match.session!.record.black).toEqual({ kind: 'friend', name: 'Bo' });
		expect(guest.match.session!.record.white).toEqual({ kind: 'friend', name: 'Ana' });
		expect(black.match.session!.phase.kind).toBe('remote');
	});

	it('plays a short game to mate and saves it on both devices as an unrated friend game', async () => {
		const { host, guest } = await setup();
		const { white, black } = await start(host, guest);
		await play(white, black, FOOLS_MATE);
		const mate = { winner: 'black', termination: 'checkmate' };
		for (const p of [white, black]) {
			expect(p.match.session!.record.result).toEqual(mate);
			expect(p.saved.at(-1)!.result).toEqual(mate);
			expect(p.saved.at(-1)!.moves).toEqual(FOOLS_MATE);
			expect(p.match.session!.rated).toBe(false);
		}
	});

	it('swaps colours on a rematch', async () => {
		const { host, guest } = await setup();
		const { white, black } = await start(host, guest);
		white.match.resign();
		await until(() => black.match.session!.phase.kind === 'over');
		expect(black.match.session!.record.result).toEqual({
			winner: 'black',
			termination: 'resignation'
		});
		white.match.offerRematch();
		await until(() => black.match.offers.rematch === 'peer');
		black.match.offerRematch();
		await until(() => white.match.game === 1 && black.match.game === 1);
		expect(white.match.color).toBe('black');
		expect(black.match.color).toBe('white');
		await play(black, white, ['e2e4', 'e7e5']);
	});

	it('agrees a draw and takes back a move when the other side says yes', async () => {
		const terms = { ...openingTerms(), hostColor: 'white' as const };
		terms.aids = { host: aids('takebacks'), guest: NO_AIDS };
		const { host, guest } = await setup({ terms });
		await start(host, guest);
		await play(host, guest, ['e2e4', 'e7e5', 'g1f3']);
		guest.match.requestTakeback();
		expect(guest.match.canRequestTakeback).toBe(false);
		expect(guest.match.offers.takeback).toBeNull();

		host.match.requestTakeback();
		await until(() => guest.match.offers.takeback?.by === 'peer');
		guest.match.answerTakeback(true);
		await until(() => host.match.session!.record.moves.length === 2);
		for (const p of [host, guest])
			expect(p.match.session!.record).toMatchObject({ moves: ['e2e4', 'e7e5'], takebacks: 1 });

		guest.match.offerDraw();
		await until(() => host.match.offers.draw?.by === 'peer');
		host.match.answerDraw(true);
		await until(() => guest.match.session!.phase.kind === 'over');
		expect(guest.match.session!.record.result).toEqual({ winner: null, termination: 'agreement' });
	});

	it('ends the game with an error when the other side moves out of turn', async () => {
		const { host, guest } = await setup({ terms: { ...openingTerms(), hostColor: 'white' } });
		await start(host, guest);
		guest.link.send({
			type: 'move',
			game: 0,
			ply: 0,
			uci: 'e2e4' as Uci,
			clockMs: null,
			thinkMs: 0,
			takebacks: 0
		} satisfies Message);
		await until(() => host.match.error !== null);
		expect(host.match.error).toBe('the other side moved out of turn');
		expect(host.match.session!.record.result).toEqual({ winner: null, termination: 'error' });
	});

	it('ends the game with an error on an illegal move', async () => {
		const { host, guest } = await setup({ terms: { ...openingTerms(), hostColor: 'white' } });
		await start(host, guest);
		await play(host, guest, ['e2e4']);
		guest.link.send({
			type: 'move',
			game: 0,
			ply: 1,
			uci: 'e7e4' as Uci,
			clockMs: null,
			thinkMs: 0,
			takebacks: 0
		} satisfies Message);
		await until(() => host.match.error !== null);
		expect(host.match.error).toBe('the other side played an illegal move');
		expect(host.saved.at(-1)!.result?.termination).toBe('error');
	});

	it('ends the game on the other device too when it finds a message impossible', async () => {
		const { host, guest } = await setup({ terms: { ...openingTerms(), hostColor: 'white' } });
		await start(host, guest);
		await play(host, guest, ['e2e4']);
		guest.link.send({ type: 'abort', game: 0, ply: 4 } satisfies Message);
		await until(() => guest.match.session!.phase.kind === 'over');
		for (const p of [host, guest])
			expect(p.saved.at(-1)).toMatchObject({
				moves: ['e2e4'],
				result: { winner: null, termination: 'error' }
			});
	});

	it('hears a flag that fell on the other device', async () => {
		const clock = { initialMs: 300, incrementMs: 0 };
		const { host, guest } = await setup({
			terms: { ...openingTerms(), hostColor: 'white', clock }
		});
		await start(host, guest);
		await play(host, guest, ['e2e4', 'e7e5', 'g1f3']);
		await until(() => host.match.session!.phase.kind === 'over');
		for (const p of [host, guest])
			expect(p.match.session!.record.result).toEqual({ winner: 'white', termination: 'timeout' });
	});

	it('lets a player claim on time when the other side has gone quiet', async () => {
		const clock = { initialMs: 200, incrementMs: 0 };
		const { host, guest } = await setup({
			terms: { ...openingTerms(), hostColor: 'white', clock }
		});
		await start(host, guest);
		await play(host, guest, ['e2e4', 'e7e5', 'g1f3']);
		guest.match.close();
		expect(host.match.claims.flag).toBe(false);
		await until(() => host.match.claims.flag);
		host.match.claimFlag();
		expect(host.match.session!.record.result).toEqual({ winner: 'white', termination: 'timeout' });
	});

	it('lets a player claim the game when the other side stays away through its turn', async () => {
		const { relay, host, guest } = await setup({
			terms: { ...openingTerms(), hostColor: 'white' }
		});
		await start(host, guest);
		await play(host, guest, ['e2e4']);
		relay.disconnect('guest');
		await until(() => !host.match.peerPresent);
		expect(host.match.claims.abandon).toBe(false);
		await until(() => host.match.claims.abandon);
		host.match.claimAbandon();
		expect(host.match.session!.record.result).toEqual({
			winner: 'white',
			termination: 'abandoned'
		});
		relay.reconnect('guest');
		await until(() => guest.match.session!.phase.kind === 'over');
		expect(guest.match.session!.record.result).toEqual({
			winner: 'white',
			termination: 'abandoned'
		});
	});

	it('drops a move that crossed a resignation, so both games end alike', async () => {
		const { relay, host, guest } = await setup({
			terms: { ...openingTerms(), hostColor: 'white' }
		});
		await start(host, guest);
		await play(host, guest, ['e2e4', 'e7e5']);
		relay.disconnect('host');
		host.match.move('g1f3' as Uci);
		guest.match.resign();
		relay.reconnect('host');
		await until(() => host.match.session!.phase.kind === 'over');
		await new Promise((r) => setTimeout(r, 100));
		for (const p of [host, guest])
			expect(p.match.session!.record).toMatchObject({
				moves: ['e2e4', 'e7e5'],
				result: { winner: 'white', termination: 'resignation' }
			});
		expect(host.match.error).toBeNull();
		expect(guest.match.error).toBeNull();
	});
});

describe('an online match under faults', () => {
	const chaos: Faults = { drop: 0.25, duplicate: 0.25, jitterMs: 15 };

	it('plays the same game on both devices through drops, duplicates, reordering, disconnects and path switches', async () => {
		const { relay, direct, host, guest } = await setup({ seed: 11, direct: true });
		const { white, black } = await start(host, guest);
		await until(() => host.link.state === 'direct');
		relay.faults = chaos;
		direct!.faults = chaos;
		const half = RUY_LOPEZ.slice(0, 10);
		await play(white, black, half);
		direct!.cut();
		relay.disconnect('guest');
		setTimeout(() => relay.reconnect('guest'), 50);
		await play(white, black, RUY_LOPEZ.slice(10, 16));
		direct!.cut();
		await play(white, black, RUY_LOPEZ.slice(16));
		await new Promise((r) => setTimeout(r, 200));
		expect(white.match.session!.record.moves).toEqual(RUY_LOPEZ);
		expect(black.match.session!.record.moves).toEqual(RUY_LOPEZ);
		expect(white.match.error).toBeNull();
		expect(black.match.error).toBeNull();
	});

	it('catches up after a reload that lost a move on the way', async () => {
		const kept: Kept[] = [];
		const { invite, relay, host, guest } = await setup({
			seed: 12,
			terms: { ...openingTerms(), hostColor: 'white' },
			keep: (k) => void kept.push(k)
		});
		await start(host, guest);
		await play(host, guest, ['e2e4', 'e7e5']);
		relay.faults = { drop: 1, duplicate: 0, jitterMs: 0 };
		host.match.move('g1f3' as Uci);
		await new Promise((r) => setTimeout(r, 50));
		expect(guest.match.session!.record.moves).toHaveLength(2);

		// The host's page reloads with the move saved but never delivered.
		const { lobby, game } = kept.at(-1)!;
		const record = host.saved.at(-1)!;
		host.match.close();
		relay.replace('host');
		relay.faults = { drop: 0, duplicate: 0, jitterMs: 0 };
		const again = await player(invite, 'host', relay, undefined, {
			resume: { lobby, game, record }
		});
		relay.reconnect('host');
		await until(() => guest.match.session!.record.moves.length === 3);
		expect(guest.match.session!.record.moves).toEqual(['e2e4', 'e7e5', 'g1f3']);
		await play(again, guest, ['b8c6']);
		expect(again.match.session!.record.moves).toEqual(['e2e4', 'e7e5', 'g1f3', 'b8c6']);
	});
});

/**
 * Sends a message from `from`'s device as a modified app would, and waits until it is handled.
 * From then on `from`'s own match hears nothing, so it never answers for the modified app.
 */
async function forge(from: Player, message: Message) {
	from.mute();
	from.link.send(message);
	await until(() => from.link.pending === 0);
}

describe('an online match across a reload', () => {
	async function reloaded(kept: Kept[], host: Player, invite: Invite, relay: MemoryRelay) {
		const { lobby, game, pending } = kept.at(-1)!;
		const record = host.saved.at(-1)!;
		host.match.close();
		relay.replace('host');
		return () =>
			player(invite, 'host', relay, undefined, { resume: { lobby, game, record, pending } });
	}

	it('holds this side to a draw offer whose acceptance reaches the reloaded page', async () => {
		const kept: Kept[] = [];
		const { invite, relay, host, guest } = await setup({
			terms: { ...openingTerms(), hostColor: 'white' },
			keep: (k) => void kept.push(k)
		});
		await start(host, guest);
		await play(host, guest, ['e2e4', 'e7e5']);
		host.match.offerDraw();
		await until(() => guest.match.offers.draw?.by === 'peer');
		const reopen = await reloaded(kept, host, invite, relay);
		guest.match.answerDraw(true);
		const again = await reopen();
		relay.reconnect('host');
		await until(() => again.match.session!.phase.kind === 'over');
		const agreed = { winner: null, termination: 'agreement' };
		expect(again.match.session!.record.result).toEqual(agreed);
		expect(guest.match.session!.record.result).toEqual(agreed);
	});

	it('starts the next game when the acceptance of its offer reaches the reloaded page', async () => {
		const kept: Kept[] = [];
		const { invite, relay, host, guest } = await setup({ keep: (k) => void kept.push(k) });
		const { white, black } = await start(host, guest);
		white.match.resign();
		await until(() => black.match.session!.phase.kind === 'over');
		host.match.offerRematch();
		await until(() => guest.match.offers.rematch === 'peer');
		const reopen = await reloaded(kept, host, invite, relay);
		guest.match.answerRematch(true);
		const again = await reopen();
		relay.reconnect('host');
		await until(() => again.match.game === 1);
		expect(again.match.color).not.toBe(guest.match.color);
		const [w, b] = again.match.color === 'white' ? [again, guest] : [guest, again];
		await play(w, b, ['e2e4', 'e7e5']);
	});

	it('takes a message about the next game as the acceptance of its offer of one', async () => {
		const { host, guest } = await setup();
		await start(host, guest);
		host.match.resign();
		await until(() => guest.match.session!.phase.kind === 'over');
		host.match.offerRematch();
		await forge(guest, {
			type: 'sync',
			game: 1,
			moves: [],
			clocks: [],
			takebacks: 0,
			result: null
		});
		expect(host.match.game).toBe(1);
		expect(host.match.session!.phase.kind).not.toBe('over');
	});
});

describe('an online match against a modified app', () => {
	async function opening(terms: Partial<Terms> = {}) {
		const all = { ...openingTerms(), hostColor: 'white' as const, ...terms };
		const { relay, host, guest } = await setup({ terms: all });
		await start(host, guest);
		return { relay, white: host, black: guest };
	}

	it('ends no game on the acceptance of a draw nobody offered', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		await forge(black, { type: 'drawAnswer', game: 0, ply: 2, accept: true });
		expect(white.match.session!.phase.kind).toBe('human');
		expect(white.match.session!.record.result).toBeNull();
	});

	it('holds this side to its draw offer when the acceptance crosses its next move', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		white.match.offerDraw();
		white.match.move('g1f3' as Uci);
		await forge(black, { type: 'drawAnswer', game: 0, ply: 2, accept: true });
		expect(white.match.session!.record).toMatchObject({
			moves: ['e2e4', 'e7e5'],
			result: { winner: null, termination: 'agreement' }
		});
	});

	it('takes back only on an answer to its own request, to the point it asked for', async () => {
		const { white, black } = await opening({ aids: { host: aids('takebacks'), guest: NO_AIDS } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		await forge(black, { type: 'takebackAnswer', game: 0, ply: 3, to: 0, accept: true });
		expect(white.match.session!.record.moves).toHaveLength(3);

		white.match.requestTakeback();
		expect(white.match.offers.takeback).toEqual({ by: 'me', ply: 3, to: 2 });
		white.match.cancelTakeback();
		await forge(black, { type: 'takebackAnswer', game: 0, ply: 3, to: 0, accept: true });
		expect(white.match.session!.record.moves).toHaveLength(3);
		// A cancelled request still binds once accepted.
		await forge(black, { type: 'takebackAnswer', game: 0, ply: 3, to: 2, accept: true });
		expect(white.match.session!.record).toMatchObject({ moves: ['e2e4', 'e7e5'], takebacks: 1 });
		await forge(black, { type: 'takebackAnswer', game: 0, ply: 3, to: 2, accept: true });
		expect(white.match.session!.record.takebacks).toBe(1);
	});

	/** Plays the Ruy Lopez on from move 3, Black's moves forged as a modified app sends them. */
	async function playOn(white: Player, black: Player) {
		const line = RUY_LOPEZ.slice(3, 10);
		for (const [i, uci] of line.entries()) {
			const ply = 3 + i;
			if (ply % 2 === 0) expect(white.match.move(uci as Uci)).toBe(true);
			else
				await forge(black, {
					type: 'move',
					game: 0,
					ply,
					uci: uci as Uci,
					clockMs: null,
					thinkMs: 0,
					takebacks: 0
				});
		}
		expect(white.match.session!.record.moves).toEqual(RUY_LOPEZ.slice(0, 10));
	}

	it('lets no copy take back to a request the other side has moved past', async () => {
		const { white, black } = await opening({ aids: { host: aids('takebacks'), guest: NO_AIDS } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		white.match.requestTakeback();
		white.match.cancelTakeback();
		await playOn(white, black);
		const sync = { type: 'sync', game: 0, clocks: [], result: null } as const;
		await forge(black, { ...sync, moves: ['e2e4', 'e7e5'] as Uci[], takebacks: 1 });
		await forge(black, { type: 'takebackAnswer', game: 0, ply: 3, to: 2, accept: true });
		expect(white.match.session!.record).toMatchObject({
			moves: RUY_LOPEZ.slice(0, 10),
			takebacks: 0
		});
	});

	it('lets no copy draw on an offer the other side has moved past', async () => {
		const { white, black } = await opening({ aids: { host: aids('takebacks'), guest: NO_AIDS } });
		await play(white, black, ['e2e4', 'e7e5']);
		white.match.offerDraw();
		expect(white.match.move('g1f3' as Uci)).toBe(true);
		white.match.requestTakeback();
		white.match.cancelTakeback();
		await playOn(white, black);
		await forge(black, {
			type: 'sync',
			game: 0,
			moves: ['e2e4', 'e7e5'] as Uci[],
			clocks: [],
			takebacks: 1,
			result: { winner: null, termination: 'agreement' }
		});
		await forge(black, { type: 'drawAnswer', game: 0, ply: 2, accept: true });
		const { record } = white.match.session!;
		expect(record.moves).toEqual(RUY_LOPEZ.slice(0, 10));
		expect(record.result?.termination).not.toBe('agreement');
	});
});

describe('an online match against a modified app making claims', () => {
	async function opening(clock: Terms['clock'] = null) {
		const { relay, host, guest } = await setup({
			terms: { ...openingTerms(), hostColor: 'white', clock }
		});
		await start(host, guest);
		return { relay, white: host, black: guest };
	}

	it('plays on through a claim on its time while its own clock has time left', async () => {
		const { white, black } = await opening({ initialMs: 60_000, incrementMs: 0 });
		await play(white, black, ['e2e4', 'e7e5']);
		await forge(black, { type: 'flag', game: 0, ply: 2, color: 'white' });
		expect(white.match.session!.phase.kind).toBe('human');
		expect(white.match.move('g1f3' as Uci)).toBe(true);
	});

	it('loses on time by its own clock when a claim on its time comes a moment early', async () => {
		const { white, black } = await opening({ initialMs: 150, incrementMs: 0 });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
		await until(() => (white.match.session!.remainingMs('white') ?? 1) <= 50);
		await forge(black, { type: 'flag', game: 0, ply: 4, color: 'white' });
		expect(white.match.session!.record.result).toBeNull();
		await until(() => white.match.session!.phase.kind === 'over');
		expect(white.match.session!.record).toMatchObject({
			moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
			result: { winner: 'black', termination: 'timeout' }
		});
	});

	it('plays on through a claim on its time that crossed a move it made with time left', async () => {
		const { white, black } = await opening({ initialMs: 600, incrementMs: 0 });
		await play(white, black, ['e2e4', 'e7e5']);
		await until(() => (white.match.session!.remainingMs('white') ?? 1e9) <= 80);
		expect(white.match.move('g1f3' as Uci)).toBe(true);
		await forge(black, { type: 'flag', game: 0, ply: 2, color: 'white' });
		expect(white.match.session!.record).toMatchObject({
			moves: ['e2e4', 'e7e5', 'g1f3'],
			result: null
		});
	});

	it('plays on through a claim of abandonment on a turn that has only just begun', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		await forge(black, { type: 'abandon', game: 0, ply: 2 });
		await forge(black, { type: 'abandon', game: 0, ply: 1 });
		expect(white.match.session!.phase.kind).toBe('human');
		expect(white.match.session!.record.result).toBeNull();
	});

	it('plays on through a claim of abandonment while it thinks, connected, past the limit', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		await new Promise((r) => setTimeout(r, 350));
		expect(white.match.peerPresent).toBe(true);
		await forge(black, { type: 'abandon', game: 0, ply: 2 });
		expect(white.match.session!.phase.kind).toBe('human');
		expect(white.match.session!.record.result).toBeNull();
	});
});

describe('an online match on a page that was away', () => {
	it('loses on a claim of abandonment when the page was gone through its turn', async () => {
		const kept: Kept[] = [];
		const { invite, relay, host, guest } = await setup({
			terms: { ...openingTerms(), hostColor: 'white' },
			keep: (k) => void kept.push(k)
		});
		await start(host, guest);
		await play(host, guest, ['e2e4', 'e7e5']);
		const { lobby, game } = kept.at(-1)!;
		const record = host.saved.at(-1)!;
		host.match.close();
		relay.replace('host');
		await until(() => guest.match.claims.abandon);
		guest.match.claimAbandon();
		const again = await player(invite, 'host', relay, undefined, {
			resume: { lobby, game, record }
		});
		relay.reconnect('host');
		await until(() => again.match.session!.phase.kind === 'over');
		const abandoned = { winner: 'black', termination: 'abandoned' };
		expect(again.match.session!.record.result).toEqual(abandoned);
		expect(guest.match.session!.record.result).toEqual(abandoned);
	});
});

describe('an online match taking a modified app’s copy of the game', () => {
	async function opening(terms: Partial<Terms> = {}) {
		const all = { ...openingTerms(), hostColor: 'white' as const, ...terms };
		const { host, guest } = await setup({ terms: all });
		await start(host, guest);
		await play(host, guest, ['e2e4', 'e7e5', 'g1f3']);
		return { white: host, black: guest };
	}

	const sync = (copy: Partial<Extract<Message, { type: 'sync' }>>): Message => ({
		type: 'sync',
		game: 0,
		moves: ['e2e4', 'e7e5', 'g1f3'] as Uci[],
		clocks: [],
		takebacks: 0,
		result: null,
		...copy
	});

	it('ends the game with an error, not the result, when it never agreed to that result', async () => {
		const results = [
			{ winner: 'black', termination: 'resignation' },
			{ winner: 'black', termination: 'abandoned' },
			{ winner: null, termination: 'agreement' },
			{ winner: null, termination: 'aborted' },
			{ winner: 'black', termination: 'timeout' }
		] as const;
		for (const result of results) {
			const { white, black } = await opening();
			await forge(black, sync({ result }));
			expect(white.match.session!.record).toMatchObject({
				moves: ['e2e4', 'e7e5', 'g1f3'],
				result: { winner: null, termination: 'error' }
			});
		}
	});

	it('keeps a finished game both sides sent alike against a later dispute', async () => {
		const { host, guest } = await setup({ terms: { ...openingTerms(), hostColor: 'white' } });
		await start(host, guest);
		await play(host, guest, FOOLS_MATE);
		await until(() => host.link.pending === 0 && guest.link.pending === 0);
		await new Promise((r) => setTimeout(r, 50));
		await forge(guest, { type: 'dispute', game: 0, ply: 4 });
		expect(host.match.session!.record.result).toEqual({
			winner: 'black',
			termination: 'checkmate'
		});
	});

	it('takes a loss the other side owns up to, and a draw this side offered', async () => {
		const first = await opening();
		await forge(first.black, sync({ result: { winner: 'white', termination: 'resignation' } }));
		expect(first.white.match.session!.record.result?.termination).toBe('resignation');

		const second = await opening();
		second.white.match.offerDraw();
		await forge(second.black, sync({ result: { winner: null, termination: 'agreement' } }));
		expect(second.white.match.session!.record.result?.termination).toBe('agreement');
	});

	it('refuses a takeback this side never asked for', async () => {
		const { white, black } = await opening({ aids: { host: aids('takebacks'), guest: NO_AIDS } });
		await forge(black, sync({ moves: ['e2e4'] as Uci[], takebacks: 1 }));
		expect(white.match.session!.record).toMatchObject({
			moves: ['e2e4', 'e7e5', 'g1f3'],
			takebacks: 0
		});
		expect(white.match.error).toBe('the two games differ');
	});

	it('takes a takeback this side asked for, to the point it asked for', async () => {
		const { white, black } = await opening({ aids: { host: aids('takebacks'), guest: NO_AIDS } });
		white.match.requestTakeback();
		white.match.cancelTakeback();
		await forge(black, sync({ moves: ['e2e4', 'e7e5'] as Uci[], takebacks: 1 }));
		expect(white.match.session!.record).toMatchObject({ moves: ['e2e4', 'e7e5'], takebacks: 1 });
	});

	it('keeps its own clock and bounds the other side’s', async () => {
		const clock = { initialMs: 60_000, incrementMs: 0 };
		const { white, black } = await opening({ clock });
		const own = [...white.match.session!.record.clocks];
		await forge(
			black,
			sync({
				moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'] as Uci[],
				clocks: [1, 999_999, 5, 999_999]
			})
		);
		const { clocks } = white.match.session!.record;
		expect(clocks.slice(0, 3)).toEqual(own);
		expect(clocks[3]).toBeLessThanOrEqual(60_000);
	});
});

describe('an online match whose two sides end it at once', () => {
	async function opening(terms: Partial<Terms> = {}) {
		const all = { ...openingTerms(), hostColor: 'white' as const, ...terms };
		const { relay, host, guest } = await setup({ terms: all });
		await start(host, guest);
		return { relay, white: host, black: guest };
	}

	/** Waits until both sides have finished and gone quiet, and returns the game both saved. */
	async function settled(white: Player, black: Player) {
		const done = () =>
			[white, black].every((p) => p.match.session!.phase.kind === 'over' && p.link.pending === 0);
		await until(done);
		await new Promise((r) => setTimeout(r, 150));
		await until(done);
		const [w, b] = [white, black].map((p) => {
			const { moves, takebacks, result } = p.saved.at(-1)!;
			return { moves, takebacks, result };
		});
		expect(w).toEqual(b);
		return w!;
	}

	it('saves the same clocks on both sides after a move arrived late', async () => {
		const { relay, white, black } = await opening({
			clock: { initialMs: 60_000, incrementMs: 0 }
		});
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		relay.disconnect('host');
		black.match.move('b8c6' as Uci);
		await new Promise((r) => setTimeout(r, 2_600));
		relay.reconnect('host');
		await until(() => white.match.session!.record.moves.length === 4);
		await play(white, black, ['f1b5']);
		black.match.resign();
		await settled(white, black);
		const [w, b] = [white, black].map((p) => p.saved.at(-1)!.clocks);
		expect(w).toEqual(b);
		expect(w).toHaveLength(5);
	}, 10_000);

	it('ends on the host’s copy when two resignations cross', async () => {
		const { relay, white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		relay.disconnect('host');
		white.match.resign();
		black.match.resign();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5'],
			takebacks: 0,
			result: { winner: 'black', termination: 'resignation' }
		});
	});

	it('ends on the host’s copy when an accepted draw crosses a resignation', async () => {
		const { relay, white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		black.match.offerDraw();
		await until(() => white.match.offers.draw?.by === 'peer');
		relay.disconnect('host');
		white.match.answerDraw(true);
		black.match.resign();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5'],
			takebacks: 0,
			result: { winner: null, termination: 'agreement' }
		});
	});

	it('ends with an error when a claim on time comes before the move that started the clock, and the player moves', async () => {
		const { relay, white, black } = await opening({ clock: { initialMs: 800, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		relay.disconnect('host');
		black.match.move('b8c6' as Uci);
		await until(() => black.match.claims.flag, 3000);
		black.match.claimFlag();
		relay.reconnect('host');
		await until(() => white.match.session!.record.moves.length === 4);
		await until(() => white.link.pending === 0 && black.link.pending === 0);
		expect(white.match.session!.phase.kind).toBe('human');
		expect(white.match.move('f1b5' as Uci)).toBe(true);
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
			takebacks: 0,
			result: { winner: null, termination: 'error' }
		});
	});

	it('ends with an error when a claim of abandonment crosses the turn it claims, delivered late', async () => {
		const { relay, white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		relay.disconnect('host');
		black.match.move('b8c6' as Uci);
		await until(() => black.match.claims.abandon, 3000);
		black.match.claimAbandon();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
			takebacks: 0,
			result: { winner: null, termination: 'error' }
		});
	});

	it('ends on the resignation when it crosses the acceptance of a takeback', async () => {
		const { relay, white, black } = await opening({
			aids: { host: aids('takebacks'), guest: NO_AIDS }
		});
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		white.match.requestTakeback();
		await until(() => black.match.offers.takeback?.by === 'peer');
		relay.disconnect('host');
		black.match.answerTakeback(true);
		white.match.resign();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5', 'g1f3'],
			takebacks: 0,
			result: { winner: 'black', termination: 'resignation' }
		});
	});

	it('takes back across a cancel and a move, then ends on the resignation that follows', async () => {
		const { relay, white, black } = await opening({
			aids: { host: aids('takebacks'), guest: NO_AIDS }
		});
		await play(white, black, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
		white.match.requestTakeback();
		await until(() => black.match.offers.takeback?.by === 'peer');
		relay.disconnect('host');
		white.match.cancelTakeback();
		expect(white.match.move('f1c4' as Uci)).toBe(true);
		black.match.answerTakeback(true);
		black.match.resign();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5'],
			takebacks: 1,
			result: { winner: 'white', termination: 'resignation' }
		});
	});
});
