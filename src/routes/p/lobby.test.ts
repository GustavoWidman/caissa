import { describe, expect, it } from 'vitest';
import { NO_AIDS, openingTerms, type LobbyState, type Terms } from '#lib/online/index.ts';
import { game } from '#lib/store/fixtures.ts';
import { clockLabel, colorOf, dressFriend, friendName, lobbyView, termRows } from './lobby.ts';

const terms = (change: Partial<Terms> = {}): Terms => ({ ...openingTerms(), ...change });

describe('clockLabel', () => {
	it('names minutes, seconds and the increment', () => {
		expect(clockLabel(null)).toBe('No clock');
		expect(clockLabel({ initialMs: 300_000, incrementMs: 3_000 })).toBe('5 min + 3 s');
		expect(clockLabel({ initialMs: 600_000, incrementMs: 0 })).toBe('10 min');
		expect(clockLabel({ initialMs: 30_000, incrementMs: 500 })).toBe('30 s + 0.5 s');
		expect(clockLabel({ initialMs: 90_000, incrementMs: 0 })).toBe('1.5 min');
	});
});

describe('colorOf', () => {
	it('gives the guest the other colour, and both random when it is', () => {
		expect(colorOf(terms({ hostColor: 'white' }), 'host')).toBe('white');
		expect(colorOf(terms({ hostColor: 'white' }), 'guest')).toBe('black');
		expect(colorOf(terms(), 'guest')).toBe('random');
	});
});

describe('termRows', () => {
	it('reads the terms from each player’s side', () => {
		const t = terms({
			hostColor: 'black',
			aids: { host: { ...NO_AIDS, evalBar: true, takebacks: true }, guest: NO_AIDS }
		});
		const host = termRows(t, t, 'host', 'Bo');
		expect(host.map((r) => [r.label, r.value])).toEqual([
			['Sides', 'You play Black'],
			['Clock', 'No clock'],
			['Takebacks', 'Only you can ask'],
			['Evaluation bar', 'Only you']
		]);
		const guest = termRows(t, t, 'guest', 'Ana');
		expect(guest.map((r) => r.value)).toEqual([
			'You play White',
			'No clock',
			'Only Ana can ask',
			'Only Ana'
		]);
	});

	it('says there are no aids when nobody has one', () => {
		const rows = termRows(terms(), terms(), 'host', 'Bo');
		expect(rows.at(-1)).toEqual({ key: 'aids', label: 'Aids', value: 'None', changed: false });
	});

	it('marks the rows a proposal changes, keeping an aid it turns off', () => {
		const agreed = terms({ aids: { host: { ...NO_AIDS, coach: true }, guest: NO_AIDS } });
		const shown = terms({
			clock: { initialMs: 300_000, incrementMs: 0 },
			aids: { host: NO_AIDS, guest: { ...NO_AIDS, takebacks: true } }
		});
		const rows = termRows(shown, agreed, 'guest', 'Ana');
		expect(rows.filter((r) => r.changed).map((r) => [r.label, r.value])).toEqual([
			['Clock', '5 min'],
			['Takebacks', 'Only you can ask'],
			['Coach', 'Off']
		]);
		expect(rows.find((r) => r.key === 'sides')?.changed).toBe(false);
	});
});

describe('lobbyView', () => {
	const base = {
		role: 'host',
		peer: { name: 'Bo', face: {} },
		agreed: { rev: 0, terms: terms() },
		proposals: { host: null, guest: null },
		failure: null
	} as unknown as LobbyState;
	const clocked = terms({ clock: { initialMs: 60_000, incrementMs: 0 } });

	it('settles once the friend is in and nothing waits', () => {
		expect(lobbyView(base)).toEqual({
			shown: terms(),
			pending: null,
			alsoMine: false,
			settled: true
		});
		expect(lobbyView({ ...base, peer: null }).settled).toBe(false);
	});

	it('shows the friend’s proposal over this side’s own', () => {
		const view = lobbyView({
			...base,
			proposals: { host: { rev: 1, terms: terms() }, guest: { rev: 2, terms: clocked } }
		});
		expect(view).toMatchObject({ shown: clocked, pending: 'friend', alsoMine: true });
		expect(view.settled).toBe(false);
	});

	it('shows this side’s own proposal while it waits', () => {
		const view = lobbyView({
			...base,
			proposals: { host: { rev: 1, terms: clocked }, guest: null }
		});
		expect(view).toMatchObject({ shown: clocked, pending: 'me', settled: false });
	});
});

describe('dressFriend', () => {
	const face = { piece: 'rook', hue: 200, prop: null } as const;
	const played = game({
		id: 'friendly',
		white: { kind: 'human', name: 'Ana' },
		black: { kind: 'friend', name: 'Bo' }
	});

	it('puts the face on the friend’s side', () => {
		expect(dressFriend(played, face).black).toEqual({ kind: 'friend', name: 'Bo', face });
		expect(dressFriend(played, face).white).toEqual(played.white);
	});

	it('keeps a face already there, and a game with no friend in it', () => {
		const other = { ...face, hue: 10 };
		const faced = dressFriend(played, face);
		expect(dressFriend(faced, other)).toBe(faced);
		const local = game({ id: 'local' });
		expect(dressFriend(local, face)).toBe(local);
		expect(dressFriend(played, null)).toBe(played);
	});

	it('calls a friend who kept the starting name Friend', () => {
		expect(friendName('You')).toBe('Friend');
		expect(friendName(null)).toBe('Friend');
		expect(friendName('Bo')).toBe('Bo');
		const unnamed = { ...played, black: { kind: 'friend', name: 'You' } as const };
		expect(dressFriend(unnamed, null).black).toEqual({ kind: 'friend', name: 'Friend' });
	});
});
