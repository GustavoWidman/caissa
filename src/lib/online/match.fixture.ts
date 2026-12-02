import { expect } from 'vitest';
import type { OpeningBook } from '#lib/chess/openings.ts';
import { legalMoves, turnOf } from '#lib/chess/position.ts';
import type { Evaluation, Uci } from '#lib/chess/types.ts';
import type { Engine } from '#lib/engine/index.ts';
import type { LiveState, SessionDeps } from '#lib/game/session.svelte.ts';
import { mulberry32 } from '#lib/random.ts';
import type { GameRecord } from '#lib/store/index.ts';
import { createCipher, newInvite, type Invite, type Role } from './crypto.ts';
import { Link } from './link.ts';
import type { Entry } from './log.ts';
import { OnlineMatch, type Kept, type MatchOptions } from './match.svelte.ts';
import type { Message } from './protocol.ts';
import { MemoryDirect, MemoryRelay } from './testing.ts';
import { NO_AIDS, openingTerms, type Terms } from './terms.ts';

/** Two online players on one test's in-memory relay, and the helpers the match tests share. */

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

/** Session needs that save every record, with a live store the page's reloads share. */
function deps(saved: GameRecord[], live: Map<string, LiveState>): Omit<SessionDeps, 'remote'> {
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

const opened: (OnlineMatch | Link)[] = [];

/** Closes every match and link the test opened. */
export function closeAll(): void {
	for (const thing of opened.splice(0)) thing.close();
}

export async function until(test: () => boolean, ms = 5000): Promise<void> {
	const end = Date.now() + ms;
	while (!test()) {
		if (Date.now() > end) throw new Error('timed out');
		await new Promise((r) => setTimeout(r, 5));
	}
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What a page holds across its reloads: its saved records, what it kept, and its live store. */
interface Storage {
	readonly saved: GameRecord[];
	readonly kept: Kept[];
	readonly live: Map<string, LiveState>;
}

export interface Player extends Storage {
	readonly role: Role;
	match: OnlineMatch;
	link: Link;
	/** Stops the match hearing the other side, so that this side's link speaks only as a test says. */
	mute(): void;
}

export interface Room {
	readonly invite: Invite;
	readonly relay: MemoryRelay;
	readonly direct: MemoryDirect | undefined;
}

export async function player(
	room: Room,
	role: Role,
	extra: Partial<MatchOptions> = {},
	storage: Storage = { saved: [], kept: [], live: new Map() }
): Promise<Player> {
	const { invite, relay, direct } = room;
	const link = new Link({
		cipher: await createCipher({ invite, role }),
		relay: relay.end(role),
		direct: direct?.connector(role),
		// Resends come 40 times as often as in the app, and the pace keeps up with them.
		retransmitMs: 40,
		ratePerSecond: 400,
		burst: 100
	});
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
		deps: deps(storage.saved, storage.live),
		secret: `${role} secret`,
		tickMs: 10,
		flagGraceMs: 100,
		abandonMs: 300,
		slackMs: 1_000,
		keep: (k) => void storage.kept.push(k),
		...extra
	});
	opened.push(match, link);
	return { ...storage, role, match, link, mute: () => void (heard = false) };
}

/** What each side's match takes beyond the fixture's own options. */
export type Sides = Partial<Record<Role, Partial<MatchOptions>>>;

export async function setup({
	terms = openingTerms(),
	seed = 1,
	direct = false,
	sides = {}
}: { terms?: Terms; seed?: number; direct?: boolean; sides?: Sides } = {}) {
	const random = mulberry32(seed);
	const room: Room = {
		invite: newInvite(),
		relay: new MemoryRelay(random),
		direct: direct ? new MemoryDirect(random) : undefined
	};
	const host = await player(room, 'host', { terms, ...sides.host });
	const guest = await player(room, 'guest', sides.guest);
	room.relay.connect();
	await until(() => guest.match.lobby.agreed !== null && host.match.lobby.peer !== null);
	return { room, relay: room.relay, direct: room.direct, host, guest };
}

/**
 * Reloads a player's page: the match closes with whatever it had in flight, and a new one
 * picks up what the page kept. The new page is off the relay until the test reconnects it.
 */
export async function reload(
	p: Player,
	room: Room,
	extra: Partial<MatchOptions> = {}
): Promise<Player> {
	const kept = p.kept.at(-1)!;
	const record = kept.gameId ? (p.saved.findLast((r) => r.id === kept.gameId) ?? null) : null;
	p.match.close();
	room.relay.replace(p.role);
	return player(room, p.role, { ...extra, resume: { ...kept, record } }, p);
}

/**
 * Holds every frame that reaches `role` from the relay for `ms` before handing it on, in order,
 * as a socket that stalls without dropping does. Returns what ends the stall; frames already
 * held still arrive late.
 */
export function stall(relay: MemoryRelay, role: Role, ms: number): () => void {
	const end = relay.end(role);
	const handlers = end.handlers!;
	end.listen({ ...handlers, frame: (f) => void setTimeout(() => handlers.frame(f), ms) });
	return () => end.listen(handlers);
}

/** Readies both sides and returns them as White and Black. */
export async function start(host: Player, guest: Player) {
	host.match.act({ type: 'ready' });
	guest.match.act({ type: 'ready' });
	await until(() => !!host.match.session && !!guest.match.session);
	return host.match.color === 'white'
		? { white: host, black: guest }
		: { white: guest, black: host };
}

/** Plays the moves in turn, each on the device of the side to move, waiting for it to land. */
export async function play(white: Player, black: Player, moves: string[]) {
	for (const uci of moves) {
		const fen = white.match.session!.liveFen;
		const [mover, other] = turnOf(fen) === 'white' ? [white, black] : [black, white];
		const before = other.match.session!.record.moves.length;
		await until(() => mover.match.session!.record.moves.length === before);
		expect(mover.match.move(uci as Uci)).toBe(true);
		await until(() => other.match.session!.record.moves.length === before + 1, 10_000);
	}
}

/**
 * Sends a message from `from`'s device as a modified app would, and waits until it is handled.
 * From then on `from`'s own match hears nothing, so it never answers for the modified app.
 */
export async function forge(from: Player, message: Message) {
	from.mute();
	from.link.send(message);
	await until(() => from.link.pending === 0);
	await wait(20);
}

/** The host's log of the game in play, as it last kept it. */
export const logOf = (p: Player): readonly Entry[] => p.kept.at(-1)!.pending.log;

/** The last saved copy of each game, in the order the games were played. */
export function games(p: Player): GameRecord[] {
	const ids = [...new Set(p.saved.map((r) => r.id))];
	return ids.map((id) => p.saved.findLast((r) => r.id === id)!);
}

/** What both sides must save alike of a game. */
export const essence = ({ moves, clocks, takebacks, result }: GameRecord) => ({
	moves,
	clocks,
	takebacks,
	result
});

/** Waits until both sides have gone quiet, then checks they saved the same games. */
export async function settled(a: Player, b: Player) {
	const quiet = () => [a, b].every((p) => p.link.pending === 0);
	await until(quiet, 10_000);
	await wait(150);
	await until(quiet, 10_000);
	const mine = games(a).map(essence);
	expect(mine).toEqual(games(b).map(essence));
	return mine.at(-1)!;
}

export const FOOLS_MATE = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
export const RUY_LOPEZ = [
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

export const aids = (...on: string[]) =>
	Object.fromEntries(Object.keys(NO_AIDS).map((k) => [k, on.includes(k)])) as typeof NO_AIDS;

/** A game with the host as White on the given terms, both sides seated. */
export async function opening(terms: Partial<Terms> = {}, seed = 1, sides: Sides = {}) {
	const all = { ...openingTerms(), hostColor: 'white' as const, ...terms };
	const ctx = await setup({ terms: all, seed, sides });
	await start(ctx.host, ctx.guest);
	return { ...ctx, white: ctx.host, black: ctx.guest };
}
