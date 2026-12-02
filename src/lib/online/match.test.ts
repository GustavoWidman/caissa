import { afterEach, describe, expect, it } from 'vitest';
import { legalMoves } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import { mulberry32 } from '#lib/random.ts';
import type { Role } from './crypto.ts';
import {
	FOOLS_MATE,
	RUY_LOPEZ,
	aids,
	closeAll,
	essence,
	forge,
	games,
	opening,
	play,
	reload,
	settled,
	setup,
	start,
	until,
	wait,
	type Player
} from './match.fixture.ts';
import type { Faults } from './testing.ts';
import { NO_AIDS, openingTerms, type Terms } from './terms.ts';

afterEach(closeAll);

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
		await settled(host, guest);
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
		await settled(host, guest);
	});

	it('agrees a draw and takes back a move when the other side says yes', async () => {
		const { host, guest } = await opening({ aids: { host: aids('takebacks'), guest: NO_AIDS } });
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
		await settled(host, guest);
	});

	it('hears a flag that fell on the other device', async () => {
		const clock = { initialMs: 300, incrementMs: 0 };
		const { host, guest } = await opening({ clock });
		await play(host, guest, ['e2e4', 'e7e5', 'g1f3']);
		await until(() => host.match.session!.phase.kind === 'over');
		const flagged = { winner: 'white', termination: 'timeout' };
		for (const p of [host, guest]) expect(p.match.session!.record.result).toEqual(flagged);
		await settled(host, guest);
	});

	it('lets a player claim on time when the other side has gone quiet', async () => {
		const clock = { initialMs: 200, incrementMs: 0 };
		const { host, guest } = await opening({ clock });
		await play(host, guest, ['e2e4', 'e7e5', 'g1f3']);
		guest.match.close();
		expect(host.match.claims.flag).toBe(false);
		await until(() => host.match.claims.flag);
		host.match.claimFlag();
		expect(host.match.session!.record.result).toEqual({ winner: 'white', termination: 'timeout' });
	});

	it('lets a player claim the game when the other side stays away through its turn', async () => {
		const { relay, host, guest } = await opening();
		await play(host, guest, ['e2e4']);
		relay.disconnect('guest');
		await until(() => !host.match.peerPresent);
		expect(host.match.claims.abandon).toBe(false);
		await until(() => host.match.claims.abandon);
		host.match.claimAbandon();
		const abandoned = { winner: 'white', termination: 'abandoned' };
		expect(host.match.session!.record.result).toEqual(abandoned);
		relay.reconnect('guest');
		await until(() => guest.match.session!.phase.kind === 'over');
		expect(guest.match.session!.record.result).toEqual(abandoned);
		expect(guest.match.error).toBeNull();
		await settled(host, guest);
	});

	it('rolls back a move of the guest’s that the host refused, and plays on', async () => {
		const { relay, host, guest } = await opening({
			aids: { host: NO_AIDS, guest: aids('takebacks') }
		});
		await play(host, guest, ['e2e4', 'e7e5', 'g1f3']);
		guest.match.requestTakeback();
		await until(() => host.match.offers.takeback?.by === 'peer');
		relay.disconnect('host');
		// The guest stops waiting and moves; the host, before it hears the move, grants the
		// takeback, so the move was made where the game no longer stands.
		guest.match.cancelTakeback();
		expect(guest.match.move('b8c6' as Uci)).toBe(true);
		expect(guest.match.session!.record.moves).toHaveLength(4);
		host.match.answerTakeback(true);
		relay.reconnect('host');
		await until(() => guest.match.session!.record.moves.length === 1);
		expect(guest.match.session!.record).toMatchObject({
			moves: ['e2e4'],
			takebacks: 1,
			result: null
		});
		expect(guest.match.session!.phase.kind).toBe('human');
		expect(guest.match.error).toBeNull();
		await play(host, guest, ['c7c5', 'g1f3']);
		expect(await settled(host, guest)).toMatchObject({
			moves: ['e2e4', 'c7c5', 'g1f3'],
			takebacks: 1,
			result: null
		});
	});
});

describe('an online match across a reload', () => {
	it('catches up after a reload that lost a move on the way', async () => {
		const { room, relay, host, guest } = await opening({}, 12);
		await play(host, guest, ['e2e4', 'e7e5']);
		relay.faults = { drop: 1, duplicate: 0, jitterMs: 0 };
		host.match.move('g1f3' as Uci);
		await wait(50);
		expect(guest.match.session!.record.moves).toHaveLength(2);
		// The host's page reloads with the move in its log but never delivered.
		const again = await reload(host, room);
		relay.faults = { drop: 0, duplicate: 0, jitterMs: 0 };
		relay.reconnect('host');
		await until(() => guest.match.session!.record.moves.length === 3);
		expect(guest.match.session!.record.moves).toEqual(['e2e4', 'e7e5', 'g1f3']);
		await play(again, guest, ['b8c6']);
		await settled(again, guest);
	});

	it('sends again a guest’s move that a reload of the guest’s page left unanswered', async () => {
		const { room, relay, host, guest } = await opening();
		await play(host, guest, ['e2e4']);
		relay.disconnect('guest');
		guest.match.move('e7e5' as Uci);
		const again = await reload(guest, room);
		expect(again.match.session!.record.moves).toEqual(['e2e4', 'e7e5']);
		relay.reconnect('guest');
		await until(() => host.match.session!.record.moves.length === 2);
		await play(host, again, ['g1f3', 'b8c6']);
		await settled(host, again);
	});

	it('holds the host to a draw offer whose acceptance reaches the reloaded page', async () => {
		const { room, relay, host, guest } = await opening();
		await play(host, guest, ['e2e4', 'e7e5']);
		host.match.offerDraw();
		await until(() => guest.match.offers.draw?.by === 'peer');
		const again = await reload(host, room);
		guest.match.answerDraw(true);
		relay.reconnect('host');
		await until(() => again.match.session!.phase.kind === 'over');
		const agreed = { winner: null, termination: 'agreement' };
		expect(again.match.session!.record.result).toEqual(agreed);
		expect((await settled(again, guest)).result).toEqual(agreed);
	});

	it('starts the next game when the acceptance of its offer reaches the reloaded page', async () => {
		const { room, relay, host, guest } = await setup();
		const { white, black } = await start(host, guest);
		white.match.resign();
		await until(() => black.match.session!.phase.kind === 'over');
		host.match.offerRematch();
		await until(() => guest.match.offers.rematch === 'peer');
		const again = await reload(host, room);
		guest.match.answerRematch(true);
		relay.reconnect('host');
		await until(() => again.match.game === 1 && guest.match.game === 1);
		expect(again.match.color).not.toBe(guest.match.color);
		const [w, b] = again.match.color === 'white' ? [again, guest] : [guest, again];
		await play(w, b, ['e2e4', 'e7e5']);
		await settled(again, guest);
	});

	it('loses on a claim of abandonment when the page was gone through its turn', async () => {
		const { room, relay, host, guest } = await opening();
		await play(host, guest, ['e2e4', 'e7e5']);
		host.match.close();
		relay.replace('host');
		await until(() => guest.match.claims.abandon);
		guest.match.claimAbandon();
		const again = await reload(host, room);
		relay.reconnect('host');
		await until(() => again.match.session!.phase.kind === 'over');
		const abandoned = { winner: 'black', termination: 'abandoned' };
		expect(again.match.session!.record.result).toEqual(abandoned);
		expect(guest.match.session!.record.result).toEqual(abandoned);
		await settled(again, guest);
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
		await play(white, black, RUY_LOPEZ.slice(0, 10));
		direct!.cut();
		relay.disconnect('guest');
		setTimeout(() => relay.reconnect('guest'), 50);
		await play(white, black, RUY_LOPEZ.slice(10, 16));
		direct!.cut();
		await play(white, black, RUY_LOPEZ.slice(16));
		await wait(200);
		expect(white.match.session!.record.moves).toEqual(RUY_LOPEZ);
		expect(black.match.session!.record.moves).toEqual(RUY_LOPEZ);
		expect(white.match.error).toBeNull();
		expect(black.match.error).toBeNull();
	});

	it('saves the same games on both sides through rematches, faults, disconnects and reloads', async () => {
		const random = mulberry32(29);
		const terms = { ...openingTerms(), clock: { initialMs: 600_000, incrementMs: 1_000 } };
		terms.aids = { host: aids('takebacks'), guest: aids('takebacks') };
		const { room, relay, host, guest } = await setup({ terms, seed: 29 });
		await start(host, guest);
		relay.faults = chaos;
		const sides: Record<Role, Player> = { host, guest };
		const GAMES = 4;
		const away = new Set<Role>();
		let reloads = 0;
		let plies = 0;

		const act = (p: Player) => {
			const s = p.match.session;
			if (!s) return;
			if (s.phase.kind === 'over') {
				if (p.match.offers.rematch !== 'me' && p.match.game < GAMES - 1) p.match.offerRematch();
				return;
			}
			if (p.match.offers.takeback?.by === 'peer') return p.match.answerTakeback(random() < 0.5);
			if (p.match.offers.draw?.by === 'peer') return p.match.answerDraw(random() < 0.3);
			if (s.phase.kind !== 'human') return;
			const roll = random();
			if (s.record.moves.length > 24 || roll < 0.01) return p.match.resign();
			if (roll < 0.03) return p.match.offerDraw();
			if (roll < 0.06 && p.match.canRequestTakeback) return p.match.requestTakeback();
			const moves = legalMoves(s.liveFen);
			if (p.match.move(moves[Math.floor(random() * moves.length)]!)) plies++;
		};

		const done = () =>
			(['host', 'guest'] as const).every((r) => {
				const m = sides[r].match;
				return m.game === GAMES - 1 && m.session?.phase.kind === 'over';
			});

		const deadline = Date.now() + 40_000;
		while (!done() && Date.now() < deadline) {
			for (const role of ['host', 'guest'] as const) if (!away.has(role)) act(sides[role]);
			const roll = random();
			const role: Role = random() < 0.5 ? 'host' : 'guest';
			if (roll < 0.02 && !away.has(role)) {
				// Off the relay for a moment.
				away.add(role);
				relay.disconnect(role);
				setTimeout(() => {
					relay.reconnect(role);
					away.delete(role);
				}, 30);
			} else if (roll < 0.03 && !away.size && sides[role].kept.length) {
				// The page reloads with whatever it had in flight.
				sides[role] = await reload(sides[role], room);
				relay.reconnect(role);
				reloads++;
			}
			await wait(5);
		}
		relay.faults = { drop: 0, duplicate: 0, jitterMs: 0 };
		for (const role of ['host', 'guest'] as const) relay.reconnect(role);
		await until(done, 20_000);
		await settled(sides.host, sides.guest);
		const played = games(sides.host);
		expect(played).toHaveLength(GAMES);
		expect(played.map(essence)).toEqual(games(sides.guest).map(essence));
		expect(played.every((g) => g.result !== null)).toBe(true);
		expect(reloads).toBeGreaterThan(0);
		expect(plies).toBeGreaterThan(20);
	}, 90_000);
});
