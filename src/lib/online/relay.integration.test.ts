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
import { Link } from './link.ts';
import { OnlineMatch } from './match.svelte.ts';
import { RelaySocket, type SocketLike } from './path.ts';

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

async function player(invite: Invite, role: Role) {
	const link = new Link({
		cipher: await createCipher({ invite, role }),
		relay: new RelaySocket({
			url: relayUrl(base, invite.room),
			protocols: relayProtocols(relayToken(invite.key)),
			connect
		})
	});
	const saved: GameRecord[] = [];
	const live = new Map<string, LiveState>();
	const match = new OnlineMatch({
		link,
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
		}
	});
	return { match, saved };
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
});
