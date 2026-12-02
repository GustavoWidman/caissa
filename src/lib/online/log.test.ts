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

	it('voids a game the guest disputes while it is on, as it stood before the disputed entry', () => {
		const played = log(
			['host', move(0, 'e2e4')],
			['guest', move(1, 'e7e5')],
			['host', move(2, 'g1f3')]
		);
		const dispute = {
			seq: 3,
			by: 'guest',
			pid: null,
			after: null,
			body: { t: 'void', at: 2 }
		} as const;
		expect(state([...played, dispute])).toMatchObject({
			moves: ['e2e4', 'e7e5'],
			result: { winner: null, termination: 'error' }
		});
		// Not an entry the guest built on, and not a game the board ended.
		const built = { ...dispute, body: { t: 'void', at: 0 } } as const;
		expect(fold([...played, built], rules)).toMatch(/built on/);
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
