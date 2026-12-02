import { describe, expect, it } from 'vitest';
import { START_FEN } from '#lib/chess/position.ts';
import type { Uci } from '#lib/chess/types.ts';
import type { Role } from './crypto.ts';
import { fold, type Body, type Entry, type GameState, type Rules } from './log.ts';

const rules: Rules = {
	startFen: START_FEN,
	clock: null,
	colors: { host: 'white', guest: 'black' },
	takebacks: { host: true, guest: false }
};

/** A log from acts in order: the guest's carry an id and the entries before them. */
function log(...acts: [Role, Body][]): Entry[] {
	return acts.map(([by, body], seq) =>
		by === 'guest' && body.t !== 'void'
			? { seq, by, pid: `p${seq}`, after: seq, body }
			: { seq, by, pid: null, after: null, body }
	);
}

const move = (ply: number, uci: string, takebacks = 0): Body => ({
	t: 'move',
	ply,
	takebacks,
	uci: uci as Uci,
	clockMs: null
});

const state = (entries: Entry[]) => fold(entries, rules) as GameState;

const timed: Rules = { ...rules, clock: { initialMs: 60_000, incrementMs: 0 } };

const clocked = (ply: number, uci: string, clockMs: number): Body => ({
	t: 'move',
	ply,
	takebacks: 0,
	uci: uci as Uci,
	clockMs
});

const draw = (ply: number): Body => ({ t: 'draw', ply, takebacks: 0 });

/** The guest's dispute, as the log's entry `seq`. */
const voidOf = (seq: number, body: { at: number; pid?: string }): Entry => ({
	seq,
	by: 'guest',
	pid: null,
	after: null,
	body: { t: 'void', ...body }
});

describe('a game’s log', () => {
	it('makes the game from its moves, the board deciding the end', () => {
		const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
		const game = state(
			log(...moves.map((m, i): [Role, Body] => [i % 2 ? 'guest' : 'host', move(i, m)]))
		);
		expect(game.moves).toEqual(moves);
		expect(game.result).toEqual({ winner: 'black', termination: 'checkmate' });
		expect(game.endedAt).toBe(3);
	});

	it('refuses a move out of turn, elsewhere in the game, or illegal', () => {
		expect(fold(log(['guest', move(0, 'e7e5')]), rules)).toMatch(/out of turn/);
		expect(fold(log(['host', move(1, 'e2e4')]), rules)).toMatch(/elsewhere/);
		expect(fold(log(['host', move(0, 'e2e5')]), rules)).toMatch(/illegal/);
	});

	it('lets an offer lapse when the side it was made to moves, not when its maker does', () => {
		const offered = log(['host', move(0, 'e2e4')], ['host', { t: 'draw', ply: 1, takebacks: 0 }]);
		const moved = state([
			...offered,
			...log(['guest', move(1, 'e7e5')]).map((e) => ({ ...e, seq: 2, pid: 'p2', after: 2 }))
		]);
		expect(moved.draw).toBeNull();
		const kept = state(
			log(['host', { t: 'draw', ply: 0, takebacks: 0 }], ['host', move(0, 'e2e4')])
		);
		expect(kept.draw).toMatchObject({ seq: 0, by: 'host' });
	});

	it('takes an answer only to a standing offer of the other side’s', () => {
		const offered = log(['host', move(0, 'e2e4')], ['host', { t: 'draw', ply: 1, takebacks: 0 }]);
		const own = {
			seq: 2,
			by: 'host',
			pid: null,
			after: null,
			body: { t: 'answer', of: 1, accept: true }
		} as const;
		expect(fold([...offered, own], rules)).toMatch(/answer to nothing/);
		const theirs = {
			seq: 2,
			by: 'guest',
			pid: 'a',
			after: 2,
			body: { t: 'answer', of: 1, accept: true }
		} as const;
		expect(state([...offered, theirs]).result).toEqual({ winner: null, termination: 'agreement' });
	});

	it('takes back to the requester’s last move, and only with the terms’ leave', () => {
		const played = log(
			['host', move(0, 'e2e4')],
			['guest', move(1, 'e7e5')],
			['host', move(2, 'g1f3')]
		);
		const ask = {
			seq: 3,
			by: 'host',
			pid: null,
			after: null,
			body: { t: 'takeback', ply: 3, takebacks: 0, to: 2 }
		} as const;
		const yes = {
			seq: 4,
			by: 'guest',
			pid: 'y',
			after: 4,
			body: { t: 'answer', of: 3, accept: true }
		} as const;
		expect(state([...played, ask, yes])).toMatchObject({ moves: ['e2e4', 'e7e5'], takebacks: 1 });
		const guestAsks = {
			...ask,
			by: 'guest',
			pid: 'q',
			after: 3,
			body: { ...ask.body, to: 1 }
		} as const;
		expect(fold([...played, guestAsks], rules)).toMatch(/terms do not allow/);
	});

	it('aborts only before both sides have moved', () => {
		expect(state(log(['guest', { t: 'abort' }])).result?.termination).toBe('aborted');
		const two = log(
			['host', move(0, 'e2e4')],
			['guest', move(1, 'e7e5')],
			['guest', { t: 'abort' }]
		);
		expect(fold(two, rules)).toMatch(/both sides have moved/);
	});

	it('voids a timed game the guest disputes while it is on, as it stood before the last move', () => {
		const played = log(
			['host', clocked(0, 'e2e4', 60_000)],
			['guest', clocked(1, 'e7e5', 60_000)],
			['host', clocked(2, 'g1f3', 59_000)]
		);
		const dispute = voidOf(3, { at: 2 });
		expect(fold([...played, dispute], timed)).toMatchObject({
			moves: ['e2e4', 'e7e5'],
			result: { winner: null, termination: 'error' }
		});
		expect(fold([...played, voidOf(3, { at: 0 })], timed)).toMatch(/built on/);
	});

	it('decides what the guest built on from the log, whatever the guest says it had', () => {
		// A guest that says it never had a single entry when it made each of its moves.
		const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'];
		const played = log(
			...moves.map((m, i): [Role, Body] => [i % 2 ? 'guest' : 'host', move(i, m)])
		).map((e) => (e.by === 'guest' ? { ...e, after: 0 } : e));
		expect(state(played).moves).toHaveLength(6);
		expect(fold([...played, voidOf(6, { at: 0 })], rules)).toMatch(/built on/);
		expect(fold([...played, voidOf(6, { at: 4 })], rules)).toMatch(/built on/);
	});

	it('leaves alone, in a game without a clock, every move the guest has not built on yet', () => {
		const played = log(
			['host', move(0, 'e2e4')],
			['guest', move(1, 'e7e5')],
			['host', move(2, 'g1f3')]
		);
		expect(fold([...played, voidOf(3, { at: 2 })], rules)).toMatch(/does not hang/);
		const offer = log(...played.map((e): [Role, Body] => [e.by, e.body]), ['host', draw(3)]);
		expect(fold([...offer, voidOf(4, { at: 3 })], rules)).toMatch(/does not hang/);
	});

	it('voids a finished game only at the host’s claim or move that ended it', () => {
		const opening = log(
			['host', clocked(0, 'f2f3', 60_000)],
			['guest', clocked(1, 'e7e5', 60_000)],
			['host', clocked(2, 'g2g4', 59_000)]
		);
		const flag = {
			seq: 3,
			by: 'host',
			pid: null,
			after: null,
			body: { t: 'flag', ply: 3, takebacks: 0, color: 'black' }
		} as const;
		const flagged = [...opening, flag] as Entry[];
		expect(fold([...flagged, voidOf(4, { at: 3 })], timed)).toMatchObject({
			moves: ['f2f3', 'e7e5', 'g2g4'],
			result: { winner: null, termination: 'error' }
		});
		expect(fold([...flagged, voidOf(4, { at: 2 })], timed)).toMatch(/already over/);
		const mates = log(
			['host', clocked(0, 'e2e4', 60_000)],
			['guest', clocked(1, 'e7e5', 60_000)],
			['host', clocked(2, 'f1c4', 59_000)],
			['guest', clocked(3, 'b8c6', 59_000)],
			['host', clocked(4, 'd1h5', 58_000)],
			['guest', clocked(5, 'g8f6', 58_000)],
			['host', clocked(6, 'h5f7', 57_000)]
		);
		expect((fold(mates, timed) as GameState).result?.termination).toBe('checkmate');
		expect(fold([...mates, voidOf(7, { at: 6 })], timed)).toMatchObject({
			moves: mates.slice(0, 6).map((e) => (e.body as { uci: string }).uci),
			result: { winner: null, termination: 'error' }
		});
		// The guest's own mate, and anything before the end, stay as they are.
		const guestMates = log(
			['host', clocked(0, 'f2f3', 60_000)],
			['guest', clocked(1, 'e7e5', 60_000)],
			['host', clocked(2, 'g2g4', 59_000)],
			['guest', clocked(3, 'd8h4', 59_000)]
		);
		expect(fold([...guestMates, voidOf(4, { at: 3 })], timed)).toMatch(/already over/);
		expect(fold([...guestMates, voidOf(4, { at: 2 })], timed)).toMatch(/built on/);
	});

	it('voids a game on at a proposal the log never took, where the log stood', () => {
		const played = log(
			['host', move(0, 'e2e4')],
			['guest', move(1, 'e7e5')],
			['host', move(2, 'g1f3')]
		);
		expect(fold([...played, voidOf(3, { at: 3, pid: 'refused' })], rules)).toMatchObject({
			moves: ['e2e4', 'e7e5', 'g1f3'],
			result: { winner: null, termination: 'error' }
		});
		// Where the log stood: the host's later entries go with it, not the guest's.
		const later = log(...played.map((e): [Role, Body] => [e.by, e.body]), ['host', draw(3)]);
		expect(fold([...later, voidOf(4, { at: 3, pid: 'refused' })], rules)).toMatchObject({
			moves: ['e2e4', 'e7e5', 'g1f3'],
			draw: null,
			result: { termination: 'error' }
		});
		expect(fold([...played, voidOf(3, { at: 1, pid: 'refused' })], rules)).toMatch(/built on/);
		expect(fold([...played, voidOf(3, { at: 2, pid: 'p1' })], rules)).toMatch(/built on|log took/);
		const over = log(['host', { t: 'resign' }]);
		expect(fold([...over, voidOf(1, { at: 1, pid: 'refused' })], rules)).toMatch(/already over/);
	});

	it('starts the next game only once both sides take it, after the end', () => {
		const ended = log(['host', { t: 'resign' }]);
		expect(fold(log(['host', { t: 'rematch' }]), rules)).toMatch(/before the game is over/);
		const offer = { seq: 1, by: 'host', pid: null, after: null, body: { t: 'rematch' } } as const;
		const early = { seq: 2, by: 'guest', pid: 'r', after: 0, body: { t: 'rematch' } } as const;
		expect(fold([...ended, offer, early], rules)).toMatch(/before the end/);
		expect(state([...ended, offer, { ...early, after: 2 }]).next).toBe(true);
	});
});
