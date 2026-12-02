import { afterEach, describe, expect, it } from 'vitest';
import type { Uci } from '#lib/chess/types.ts';
import type { Body, Entry } from './log.ts';
import {
	FOOLS_MATE,
	RUY_LOPEZ,
	aids,
	closeAll,
	forge,
	logOf,
	opening,
	play,
	reload,
	settled,
	until,
	wait,
	type Player
} from './match.fixture.ts';
import { NO_AIDS } from './terms.ts';

afterEach(closeAll);

const resignation = (winner: 'white' | 'black') => ({ winner, termination: 'resignation' });
const ERROR = { winner: null, termination: 'error' };

/** The host's next entry, as a modified host app would append it. */
function entry(host: Player, body: Body): Entry {
	return { seq: logOf(host).length, by: 'host', pid: null, after: null, body };
}

/** The guest's proposal, as a modified guest app would send it. */
function act(guest: Player, body: Body, pid = `forged-${Math.random().toString(36).slice(2)}`) {
	const after = guest.kept.at(-1)!.pending.log.length;
	return { type: 'act', game: guest.match.game, pid, after, body } as const;
}

describe('two honest sides whose acts cross', () => {
	it('resign × resign: the host’s resignation, first in its log, ends the game', async () => {
		const { relay, white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		relay.disconnect('host');
		white.match.resign();
		black.match.resign();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5'],
			clocks: [],
			takebacks: 0,
			result: resignation('black')
		});
		expect([white.match.error, black.match.error]).toEqual([null, null]);
	});

	it('draw acceptance × resignation: the host’s acceptance comes first, so the game is drawn', async () => {
		const { relay, white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		black.match.offerDraw();
		await until(() => white.match.offers.draw?.by === 'peer');
		relay.disconnect('host');
		white.match.answerDraw(true);
		black.match.resign();
		relay.reconnect('host');
		expect(await settled(white, black)).toMatchObject({
			moves: ['e2e4', 'e7e5'],
			result: { winner: null, termination: 'agreement' }
		});
	});

	it('takeback acceptance × resignation: the host resigns first, and the acceptance comes too late', async () => {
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
			clocks: [],
			takebacks: 0,
			result: resignation('black')
		});
	});

	it('takeback acceptance × cancel and move: the takeback, taken first, removes the move; the resignation after it stands', async () => {
		const { relay, white, black } = await opening({
			aids: { host: aids('takebacks'), guest: NO_AIDS }
		});
		await play(white, black, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
		white.match.requestTakeback();
		await until(() => black.match.offers.takeback?.by === 'peer');
		relay.disconnect('guest');
		white.match.cancelTakeback();
		expect(white.match.move('f1c4' as Uci)).toBe(true);
		black.match.answerTakeback(true);
		black.match.resign();
		relay.reconnect('guest');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5'],
			clocks: [],
			takebacks: 1,
			result: resignation('white')
		});
	});

	it('flag claim × move: the host’s clock ran while it was off the link, so the claim after the move stands', async () => {
		const { relay, white, black } = await opening({ clock: { initialMs: 1500, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		relay.disconnect('host');
		black.match.move('b8c6' as Uci);
		await until(() => black.match.claims.flag, 4000);
		black.match.claimFlag();
		expect(black.match.session!.phase.kind).toBe('over');
		relay.reconnect('host');
		expect(await settled(white, black)).toMatchObject({
			moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
			result: { winner: 'black', termination: 'timeout' }
		});
		expect([white.match.error, black.match.error]).toEqual([null, null]);
	}, 10_000);

	it('flag claim × move: a claim the host’s move overtook is refused, and the game goes on', async () => {
		const { relay, white, black } = await opening({ clock: { initialMs: 1500, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
		relay.disconnect('guest');
		await wait(1_200);
		expect(white.match.move('f1b5' as Uci)).toBe(true);
		await until(() => black.match.claims.flag, 4000);
		black.match.claimFlag();
		relay.reconnect('guest');
		await until(() => black.match.session!.record.moves.length === 5);
		await until(() => black.match.session!.phase.kind !== 'over');
		expect(await settled(white, black)).toMatchObject({
			moves: RUY_LOPEZ.slice(0, 5),
			result: null
		});
		expect([white.match.error, black.match.error]).toEqual([null, null]);
	}, 10_000);

	it('flag claim × move: the host’s claim comes first, the guest’s clock had time, and the game ends in error on both', async () => {
		const { relay, white, black } = await opening({ clock: { initialMs: 800, incrementMs: 0 } });
		await play(white, black, ['f2f3', 'e7e5', 'g2g4']);
		relay.disconnect('host');
		expect(black.match.move('d8h4' as Uci)).toBe(true);
		await until(() => white.match.claims.flag, 3000);
		white.match.claimFlag();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['f2f3', 'e7e5', 'g2g4'],
			clocks: [800, 800, expect.any(Number)],
			takebacks: 0,
			result: ERROR
		});
		expect(black.match.error).toBe('a claim on this side’s time while its clock had time left');
	});

	it('abandonment claim × move: a host whose page stayed open refuses the claim, and both end in error', async () => {
		const { relay, white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		relay.disconnect('host');
		black.match.move('b8c6' as Uci);
		await until(() => black.match.claims.abandon, 3000);
		black.match.claimAbandon();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
			clocks: [],
			takebacks: 0,
			result: ERROR
		});
		expect(black.match.error).toBe('a claim of this side’s refused though the rules allowed it');
	});

	it('saves the same clocks on both sides after a move arrived late', async () => {
		const { relay, white, black } = await opening({
			clock: { initialMs: 60_000, incrementMs: 0 }
		});
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		relay.disconnect('host');
		black.match.move('b8c6' as Uci);
		await wait(2_600);
		relay.reconnect('host');
		await until(() => white.match.session!.record.moves.length === 4);
		await play(white, black, ['f1b5']);
		black.match.resign();
		const game = await settled(white, black);
		expect(game.clocks).toHaveLength(5);
		expect(game.result).toEqual(resignation('white'));
	}, 10_000);

	it('a two-ply takeback × resignation: the host grants it first, and the resignation ends the shorter game', async () => {
		const { relay, white, black } = await opening({
			aids: { host: NO_AIDS, guest: aids('takebacks') }
		});
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		black.match.requestTakeback();
		expect(black.match.offers.takeback).toMatchObject({ by: 'me', to: 1 });
		await until(() => white.match.offers.takeback?.by === 'peer');
		relay.disconnect('host');
		white.match.answerTakeback(true);
		black.match.resign();
		relay.reconnect('host');
		expect(await settled(white, black)).toEqual({
			moves: ['e2e4'],
			clocks: [],
			takebacks: 1,
			result: resignation('white')
		});
	});

	it('a rematch both sides take while the game’s end is still on its way starts once both have the end', async () => {
		const { relay, white, black } = await opening({ clock: { initialMs: 60_000, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5']);
		relay.disconnect('host');
		white.match.resign();
		black.match.resign();
		white.match.offerRematch();
		black.match.offerRematch();
		expect(black.match.offers.rematch).toBe('me');
		const first = [white, black].map((p) => p.match.session!);
		relay.reconnect('host');
		await until(() => white.match.game === 1 && black.match.game === 1);
		for (const s of first) expect(s.record.result).toEqual(resignation('black'));
		await play(black, white, ['d2d4', 'd7d5']);
		const game = await settled(white, black);
		expect(game.moves).toEqual(['d2d4', 'd7d5']);
	});

	it('resign × resign across a reload of the host’s page: the host’s kept log still decides', async () => {
		const { room, relay, white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		relay.disconnect('host');
		white.match.resign();
		black.match.resign();
		await wait(20);
		const again = await reload(white, room);
		relay.reconnect('host');
		expect(await settled(again, black)).toMatchObject({
			moves: ['e2e4', 'e7e5'],
			result: resignation('black')
		});
	});
});

describe('a modified guest app', () => {
	it('wins nothing by claiming abandonment against a host thinking, connected, past the limit', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		await wait(350);
		expect(white.match.peerPresent).toBe(true);
		await forge(black, act(black, { t: 'abandon', ply: 2, takebacks: 0 }));
		expect(white.match.session!.phase.kind).toBe('human');
		expect(white.match.move('g1f3' as Uci)).toBe(true);
	});

	it('wins nothing by claiming abandonment after it left on the host’s turn and came back', async () => {
		const { relay, white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		relay.disconnect('guest');
		await wait(400);
		relay.reconnect('guest');
		await until(() => white.match.peerPresent);
		await forge(black, act(black, { t: 'abandon', ply: 2, takebacks: 0 }));
		expect(white.match.session!.record.result).toBeNull();
	});

	it('wins nothing by claiming time at the ply before a move made with time left', async () => {
		const { white, black } = await opening({ clock: { initialMs: 600, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5']);
		await until(() => (white.match.session!.remainingMs('white') ?? 1e9) <= 80);
		expect(white.match.move('g1f3' as Uci)).toBe(true);
		await forge(black, act(black, { t: 'flag', ply: 2, takebacks: 0, color: 'white' }));
		expect(white.match.session!.record).toMatchObject({
			moves: ['e2e4', 'e7e5', 'g1f3'],
			result: null
		});
	});

	it('wins nothing by claiming time while the host’s clock has time left', async () => {
		const { white, black } = await opening({ clock: { initialMs: 60_000, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5']);
		await forge(black, act(black, { t: 'flag', ply: 2, takebacks: 0, color: 'white' }));
		expect(white.match.session!.phase.kind).toBe('human');
	});

	it('cannot move out of turn or play an illegal move, and the game goes on', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4']);
		const move = (ply: number, uci: string) =>
			act(black, { t: 'move', ply, takebacks: 0, uci: uci as Uci, clockMs: null });
		await forge(black, move(1, 'e7e4'));
		await forge(black, move(0, 'e2e4'));
		expect(white.match.session!.record.moves).toEqual(['e2e4']);
		expect(white.match.error).toBeNull();
		expect(white.match.session!.phase.kind).toBe('remote');
	});

	it('cannot report more time than the turn left it', async () => {
		const { white, black } = await opening({ clock: { initialMs: 60_000, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		await wait(2_400);
		const move = { t: 'move', ply: 3, takebacks: 0, uci: 'b8c6' as Uci, clockMs: 60_000 } as const;
		await forge(black, act(black, move));
		const { clocks } = white.match.session!.record;
		expect(clocks).toHaveLength(4);
		expect(clocks[3]).toBeLessThanOrEqual(60_000 - 300);
		expect(white.match.error).toBeNull();
	});

	it('cannot accept a draw nobody offered, or one the host made before the guest moved', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		await forge(black, act(black, { t: 'answer', of: 0, accept: true }));
		expect(white.match.session!.record.result).toBeNull();
	});

	it('cannot take back to a request the host cancelled and it moved past', async () => {
		const { white, black } = await opening({ aids: { host: aids('takebacks'), guest: NO_AIDS } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		white.match.requestTakeback();
		await until(() => black.match.offers.takeback?.by === 'peer');
		const request = logOf(white).length - 1;
		white.match.cancelTakeback();
		await play(white, black, ['b8c6', 'f1b5']);
		await forge(black, act(black, { t: 'answer', of: request, accept: true }));
		expect(white.match.session!.record).toMatchObject({
			moves: RUY_LOPEZ.slice(0, 5),
			takebacks: 0
		});
	});

	it('cannot draw on an old offer and an old takeback request of the host’s', async () => {
		const { white, black } = await opening({ aids: { host: aids('takebacks'), guest: NO_AIDS } });
		await play(white, black, ['e2e4', 'e7e5']);
		white.match.offerDraw();
		const draw = logOf(white).length - 1;
		expect(white.match.move('g1f3' as Uci)).toBe(true);
		white.match.requestTakeback();
		const takeback = logOf(white).length - 1;
		white.match.cancelTakeback();
		await until(() => black.match.session!.record.moves.length === 3);
		await play(white, black, RUY_LOPEZ.slice(3, 9));
		black.mute();
		await forge(black, act(black, { t: 'answer', of: takeback, accept: true }));
		await forge(black, act(black, { t: 'answer', of: draw, accept: true }));
		await forge(black, act(black, { t: 'draw', ply: 2, takebacks: 0 }));
		const { record } = white.match.session!;
		expect(record.moves).toEqual(RUY_LOPEZ.slice(0, 9));
		expect(record.result).toBeNull();
	});

	it('cannot void a finished game by disputing it', async () => {
		const { white, black } = await opening();
		await play(white, black, FOOLS_MATE);
		await settled(white, black);
		await forge(black, { type: 'dispute', game: 0, at: 3, reason: 'sore loser' });
		await forge(black, { type: 'dispute', game: 0, at: 0, reason: 'sore loser' });
		expect(white.match.session!.record.result).toEqual({
			winner: 'black',
			termination: 'checkmate'
		});
	});

	it('cannot take a rematch before the game’s end has reached it', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		white.match.resign();
		white.match.offerRematch();
		const before = { ...act(black, { t: 'rematch' }), after: 0 };
		await forge(black, before);
		expect(white.match.game).toBe(0);
	});
});

describe('a modified host app', () => {
	it('wins nothing by claiming abandonment against a guest that was here', async () => {
		const { white, black } = await opening({ hostColor: 'black' });
		const [w, b] = [black, white];
		await play(w, b, ['e2e4', 'e7e5']);
		await wait(350);
		await forge(b, {
			type: 'entry',
			game: 0,
			entry: entry(b, { t: 'abandon', ply: 2, takebacks: 0 })
		});
		expect(w.match.session!.record.result).toEqual(ERROR);
		expect(w.match.error).toBe('a claim of abandonment while this side’s page was open');
	});

	it('wins nothing by claiming time against a guest whose clock has time left', async () => {
		const { white, black } = await opening({
			hostColor: 'black',
			clock: { initialMs: 60_000, incrementMs: 0 }
		});
		const [w, b] = [black, white];
		await play(w, b, ['e2e4', 'e7e5']);
		const flag = { t: 'flag', ply: 2, takebacks: 0, color: 'white' } as const;
		await forge(b, { type: 'entry', game: 0, entry: entry(b, flag) });
		expect(w.match.session!.record.result).toEqual(ERROR);
	});

	it('cannot report more time than its turn left it', async () => {
		const { white, black } = await opening({ clock: { initialMs: 60_000, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5']);
		await wait(2_400);
		const move = { t: 'move', ply: 2, takebacks: 0, uci: 'g1f3' as Uci, clockMs: 60_000 } as const;
		await forge(white, { type: 'entry', game: 0, entry: entry(white, move) });
		expect(black.match.session!.record).toMatchObject({ moves: ['e2e4', 'e7e5'], result: ERROR });
		expect(black.match.error).toBe('a move reporting more time than the turn left');
	});

	it('cannot drain the guest’s clock by cutting the time of its move', async () => {
		const { white, black } = await opening({ clock: { initialMs: 60_000, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		white.mute();
		black.match.move('b8c6' as Uci);
		await until(() => black.link.pending === 0);
		const proposal = black.kept.at(-1)!.pending.proposals.at(-1)!;
		const cut = { ...proposal.body, clockMs: 1 } as Body;
		const forged: Entry = {
			...entry(white, cut),
			by: 'guest',
			pid: proposal.pid,
			after: proposal.after
		};
		await forge(white, { type: 'entry', game: 0, entry: forged });
		expect(black.match.session!.record.result).toEqual(ERROR);
		expect(black.match.error).toBe('a clock of this side’s cut by more than the network took');
	});

	it('cannot put an act in the guest’s name that it never proposed', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		const resign: Entry = {
			...entry(white, { t: 'resign' }),
			by: 'guest',
			pid: 'made-up',
			after: 2
		};
		await forge(white, { type: 'entry', game: 0, entry: resign });
		expect(black.match.session!.record.result).toEqual(ERROR);
		expect(black.match.error).toBe('an act of this side’s that it never proposed');
	});

	it('cannot replace the guest’s mating move once both have it', async () => {
		const { white, black } = await opening();
		await play(white, black, FOOLS_MATE);
		await settled(white, black);
		const swap: Entry = {
			...logOf(white)[3]!,
			body: { t: 'move', ply: 3, takebacks: 0, uci: 'b8c6' as Uci, clockMs: null }
		};
		await forge(white, { type: 'entry', game: 0, entry: swap });
		expect(black.match.session!.record).toMatchObject({
			moves: FOOLS_MATE,
			result: { winner: 'black', termination: 'checkmate' }
		});
	});

	it('cannot turn a drawn game into an abort, or void a finished one', async () => {
		const { white, black } = await opening();
		await play(white, black, RUY_LOPEZ.slice(0, 6));
		black.match.offerDraw();
		await until(() => white.match.offers.draw?.by === 'peer');
		white.match.answerDraw(true);
		await settled(white, black);
		await forge(white, { type: 'entry', game: 0, entry: entry(white, { t: 'abort' }) });
		const forgedVoid: Entry = { ...entry(white, { t: 'void', at: 0 }), by: 'guest' };
		await forge(white, { type: 'entry', game: 0, entry: forgedVoid });
		expect(black.match.session!.record.result).toEqual({ winner: null, termination: 'agreement' });
		expect(black.match.error).toBeNull();
	});

	it('cannot zero the guest’s clocks once the game is over', async () => {
		const clock = { initialMs: 60_000, incrementMs: 0 };
		const { white, black } = await opening({ clock });
		await play(white, black, FOOLS_MATE);
		const game = await settled(white, black);
		for (const e of logOf(white)) {
			const body = e.body.t === 'move' ? { ...e.body, clockMs: 0 } : e.body;
			await forge(white, { type: 'entry', game: 0, entry: { ...e, body } });
		}
		expect(black.saved.at(-1)!.clocks).toEqual(game.clocks);
	});

	it('cannot refuse the guest’s legal move, run its clock down and flag it', async () => {
		const { white, black } = await opening({ clock: { initialMs: 1500, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		white.mute();
		expect(black.match.move('b8c6' as Uci)).toBe(true);
		await until(() => black.kept.at(-1)!.pending.proposals.length === 1);
		const { pid } = black.kept.at(-1)!.pending.proposals[0]!;
		const seq = logOf(white).length;
		await forge(white, { type: 'refuse', game: 0, pid, reason: 'no', seq });
		expect(black.match.error).toBe('an act of this side’s refused though the rules allowed it');
		await wait(1_700);
		const flag = entry(white, { t: 'flag', ply: 3, takebacks: 0, color: 'black' });
		await forge(white, { type: 'entry', game: 0, entry: flag });
		expect(black.saved.at(-1)!.result).toEqual(ERROR);
		expect(black.match.session!.record.moves).toEqual(['e2e4', 'e7e5', 'g1f3']);
	});

	it('cannot flag the guest on a turn whose move it refused, before the guest has the log that far', async () => {
		const { white, black } = await opening({ clock: { initialMs: 1500, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		white.mute();
		expect(black.match.move('b8c6' as Uci)).toBe(true);
		await until(() => black.kept.at(-1)!.pending.proposals.length === 1);
		const { pid } = black.kept.at(-1)!.pending.proposals[0]!;
		// A refusal from a log the guest does not have yet, then a flag on the turn.
		await wait(1_700);
		const offer = entry(white, { t: 'draw', ply: 3, takebacks: 0 });
		const flag = { ...entry(white, { t: 'flag', ply: 3, takebacks: 0, color: 'black' }), seq: 4 };
		await forge(white, { type: 'refuse', game: 0, pid, reason: 'no', seq: 4 });
		expect(black.match.error).toBeNull();
		await forge(white, { type: 'entry', game: 0, entry: offer });
		await forge(white, { type: 'entry', game: 0, entry: flag });
		expect(black.saved.at(-1)!.result).toEqual(ERROR);
	});

	it('cannot refuse a claim on its own time that its clock bears out', async () => {
		const { white, black } = await opening({ clock: { initialMs: 600, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
		// A modified host that never owns up to its own flag.
		white.mute();
		white.match.session!.dispose();
		await until(() => black.match.claims.flag, 3000);
		black.match.claimFlag();
		await until(() => black.kept.at(-1)!.pending.proposals.length === 1);
		const { pid } = black.kept.at(-1)!.pending.proposals[0]!;
		const seq = logOf(white).length;
		await forge(white, {
			type: 'refuse',
			game: 0,
			pid,
			reason: 'this side’s clock had time left',
			seq
		});
		expect(black.match.session!.record.result).toEqual(ERROR);
		expect(black.match.error).toBe('a claim of this side’s refused though the rules allowed it');
	});

	it('cannot leave the guest’s move unanswered for good', async () => {
		const { white, black } = await opening({}, 1, { guest: { answerMs: 400 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		white.mute();
		expect(black.match.move('b8c6' as Uci)).toBe(true);
		await until(() => black.match.error !== null, 3000);
		expect(black.match.error).toBe('an act of this side’s the other side never answered');
		expect(black.saved.at(-1)!).toMatchObject({ moves: RUY_LOPEZ.slice(0, 3), result: ERROR });
	});

	it('cannot sit on the guest’s move to think on the guest’s time', async () => {
		const { white, black } = await opening({ clock: { initialMs: 60_000, incrementMs: 0 } });
		await play(white, black, ['e2e4', 'e7e5', 'g1f3']);
		const kept = white.match.session!.record.clocks[2]!;
		white.mute();
		expect(black.match.move('b8c6' as Uci)).toBe(true);
		await until(() => black.kept.at(-1)!.pending.proposals.length === 1);
		const p = black.kept.at(-1)!.pending.proposals[0]!;
		// The modified host holds the move while it thinks, then takes it and answers at once.
		await wait(2_500);
		const seq = logOf(white).length;
		const echo: Entry = { seq, by: 'guest', pid: p.pid, after: p.after, body: p.body };
		const reply: Entry = {
			seq: seq + 1,
			by: 'host',
			pid: null,
			after: null,
			body: { t: 'move', uci: 'f1b5' as Uci, ply: 4, takebacks: 0, clockMs: kept }
		};
		await forge(white, { type: 'entry', game: 0, entry: echo });
		await forge(white, { type: 'entry', game: 0, entry: reply });
		expect(black.match.error).toBe('a move reporting more time than the turn left');
		expect(black.saved.at(-1)!).toMatchObject({ moves: RUY_LOPEZ.slice(0, 4), result: ERROR });
	});

	it('cannot start the next game in the guest’s name', async () => {
		const { white, black } = await opening();
		await play(white, black, ['e2e4', 'e7e5']);
		black.match.resign();
		await settled(white, black);
		white.match.offerRematch();
		await until(() => black.match.offers.rematch === 'peer');
		const taken: Entry = {
			...entry(white, { t: 'rematch' }),
			by: 'guest',
			pid: 'made-up',
			after: 4
		};
		await forge(white, { type: 'entry', game: 0, entry: taken });
		expect(black.match.game).toBe(0);
	});
});
