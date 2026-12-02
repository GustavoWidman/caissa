import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OpeningBook } from '#lib/chess/openings.ts';
import { turnOf } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import type { LiveState } from '#lib/game/session.svelte.ts';
import { mulberry32 } from '#lib/random.ts';
import type { GameRecord } from '#lib/store/index.ts';
import {
	createCipher,
	newInvite,
	relayProtocols,
	relayToken,
	relayUrl,
	type Invite,
	type Role
} from './crypto.ts';
import { Link, type LinkOptions } from './link.ts';
import { OnlineMatch, type MatchOptions } from './match.svelte.ts';
import { RelaySocket, type SocketLike } from './path.ts';
import { openingTerms } from './terms.ts';

const ORIGIN = 'http://caissa.test';
const RELAY = fileURLToPath(new URL('../../../relay/main.ts', import.meta.url));

let relay: ChildProcess;
let base: string;

beforeAll(async () => {
	relay = spawn('bun', [RELAY, '--port', '0', '--origin', ORIGIN], {
		stdio: ['ignore', 'pipe', 'inherit']
	});
	base = await new Promise<string>((resolve, reject) => {
		let out = '';
		relay.stdout!.on('data', (chunk: Buffer) => {
			out += chunk.toString();
			const url = /listening on (http:\/\/\S+)/.exec(out)?.[1];
			if (url) resolve(url);
		});
		relay.on('exit', (code) => reject(new Error(`the relay exited with ${code}`)));
	});
});

afterAll(() => {
	relay?.kill();
});

/** Node's and Bun's WebSocket both take request headers, which a browser sets by itself. */
type WithHeaders = new (
	url: string,
	init: { headers: Record<string, string>; protocols: string[] }
) => SocketLike;
const connect = (url: string, protocols: readonly string[]) =>
	new (WebSocket as unknown as WithHeaders)(url, {
		headers: { Origin: ORIGIN },
		protocols: [...protocols]
	});

const NO_BOOK: OpeningBook = {
	opening: () => undefined,
	isBook: () => false,
	continuations: () => []
};

async function link(invite: Invite, role: Role, pace: Partial<LinkOptions> = {}) {
	return new Link({
		cipher: await createCipher({ invite, role }),
		relay: new RelaySocket({
			url: relayUrl(base, invite.room),
			protocols: relayProtocols(relayToken(invite.key)),
			connect
		}),
		...pace
	});
}

async function player(
	invite: Invite,
	role: Role,
	extra: Partial<MatchOptions> = {},
	pace: Partial<LinkOptions> = {}
) {
	const wire = await link(invite, role, pace);
	const saved: GameRecord[] = [];
	const live = new Map<string, LiveState>();
	const match = new OnlineMatch({
		link: wire,
		role,
		me: { name: role === 'host' ? 'Ana' : 'Bo', face: {} },
		app: 'test',
		secret: `${role} secret`,
		deps: {
			save: (game) => void saved.push(structuredClone(game)),
			startEngine: () => Promise.reject(new Error('no engine in this test')),
			book: async () => NO_BOOK,
			random: mulberry32(1),
			sound: () => undefined,
			live: {
				get: (id) => live.get(id),
				set: (id, state) => void live.set(id, state),
				clear: (id) => void live.delete(id)
			}
		},
		...extra
	});
	return { match, saved, link: wire };
}

/** Counts the times a link drops off the relay from now on. */
function drops(l: Link): () => number {
	let count = 0;
	l.on('state', (state) => {
		if (state === 'reconnecting') count++;
	});
	return () => count;
}

async function until(test: () => boolean, ms = 10_000): Promise<void> {
	const end = Date.now() + ms;
	while (!test()) {
		if (Date.now() > end) throw new Error('timed out');
		await new Promise((r) => setTimeout(r, 10));
	}
}

describe('two players through the relay process', () => {
	it('agree on terms and play a short game to mate', { timeout: 30_000 }, async () => {
		const invite = newInvite();
		const host = await player(invite, 'host');
		const guest = await player(invite, 'guest');
		try {
			await until(() => host.match.connection === 'relayed' && guest.match.lobby.agreed !== null);
			guest.match.act({ type: 'setClock', clock: { initialMs: 120_000, incrementMs: 1_000 } });
			await until(() => host.match.lobby.proposals.guest !== null);
			host.match.act({ type: 'accept' });
			await until(() => guest.match.lobby.agreed?.rev === 2);
			host.match.act({ type: 'ready' });
			guest.match.act({ type: 'ready' });
			await until(() => !!host.match.session && !!guest.match.session);
			expect(host.match.color).not.toBe(guest.match.color);

			const byColor = host.match.color === 'white' ? [host, guest] : [guest, host];
			for (const uci of ['f2f3', 'e7e5', 'g2g4', 'd8h4'] as Uci[]) {
				const side = turnOf(host.match.session!.liveFen) === 'white' ? 0 : 1;
				const [mover, other] = [byColor[side]!, byColor[1 - side]!];
				const before = other.match.session!.record.moves.length;
				expect(mover.match.move(uci)).toBe(true);
				await until(() => other.match.session!.record.moves.length === before + 1);
			}

			const mate = { winner: 'black', termination: 'checkmate' };
			for (const p of [host, guest]) {
				expect(p.match.session!.record.result).toEqual(mate);
				expect(p.match.session!.record.timeControl).toEqual({
					initialMs: 120_000,
					incrementMs: 1_000
				});
				expect(p.saved.at(-1)!.result).toEqual(mate);
				expect(p.match.error).toBeNull();
			}
			expect(host.match.session!.record.moves).toEqual(guest.match.session!.record.moves);
		} finally {
			host.match.close();
			guest.match.close();
		}
	});

	it(
		'delivers a burst of messages at its own pace without falling off the relay',
		{ timeout: 30_000 },
		async () => {
			const invite = newInvite();
			const host = await link(invite, 'host');
			const guest = await link(invite, 'guest');
			const got: unknown[] = [];
			guest.on('message', (m) => void got.push(m));
			try {
				await until(() => host.peerPresent && guest.peerPresent);
				const dropped = drops(host);
				for (let i = 0; i < 120; i++) host.send(i);
				await until(() => got.length === 120, 20_000);
				expect(got).toEqual(Array.from({ length: 120 }, (_, i) => i));
				expect(dropped()).toBe(0);
			} finally {
				host.close();
				guest.close();
			}
		}
	);

	it(
		'keeps the host on the relay through a modified guest’s flood of requests, and plays on',
		{ timeout: 60_000 },
		async () => {
			const invite = newInvite();
			const terms = { ...openingTerms(), hostColor: 'white' as const };
			const host = await player(invite, 'host', { terms, abandonMs: 5_000 });
			// A modified guest app, which sends as fast as it likes.
			const guest = await player(invite, 'guest', {}, { ratePerSecond: 1_000, burst: 1_000 });
			try {
				await until(() => host.match.connection === 'relayed' && guest.match.lobby.agreed !== null);
				host.match.act({ type: 'ready' });
				guest.match.act({ type: 'ready' });
				await until(() => !!host.match.session && !!guest.match.session);
				const byColor = [host, guest];
				const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6'];
				for (const uci of moves as Uci[]) {
					const side = turnOf(host.match.session!.liveFen) === 'white' ? 0 : 1;
					const [mover, other] = [byColor[side]!, byColor[1 - side]!];
					const before = other.match.session!.record.moves.length;
					expect(mover.match.move(uci)).toBe(true);
					await until(() => other.match.session!.record.moves.length === before + 1);
				}
				const dropped = drops(host.link);
				const ask = setInterval(() => {
					for (let i = 0; i < 5; i++) guest.link.send({ type: 'since', game: 0, seq: i });
				}, 100);
				await new Promise((r) => setTimeout(r, 6_000));
				clearInterval(ask);
				// The host was here all along: a claim of abandonment gets the guest nothing.
				const after = moves.length;
				const body = { t: 'abandon', ply: after, takebacks: 0 };
				guest.link.send({ type: 'act', game: 0, pid: 'forged-abandon', after, body });
				await new Promise((r) => setTimeout(r, 1_000));
				expect(host.match.session!.record.result).toBeNull();
				expect(dropped()).toBe(0);
				expect(host.match.move('e1g1' as Uci)).toBe(true);
				await until(() => guest.match.session!.record.moves.length === after + 1, 20_000);
			} finally {
				host.match.close();
				guest.match.close();
			}
		}
	);
});
