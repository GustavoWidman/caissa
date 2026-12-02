import type { Color } from '#lib/chess/types.ts';
import { ASSIST_LABELS } from '#lib/game/setup.ts';
import type { LobbyState, Role, Terms } from '#lib/online/index.ts';
import { DEFAULT_SETTINGS } from '#lib/store/defaults.ts';
import {
	ASSIST_KEYS,
	type AssistKey,
	type GameRecord,
	type OwnFace,
	type TimeControl
} from '#lib/store/index.ts';

const other = (role: Role): Role => (role === 'host' ? 'guest' : 'host');
const capital = (color: Color) => (color === 'white' ? 'White' : 'Black');

/** The colour a player has under the terms, or random. */
export function colorOf(terms: Terms, role: Role): Color | 'random' {
	const { hostColor } = terms;
	if (hostColor === 'random' || role === 'host') return hostColor;
	return hostColor === 'white' ? 'black' : 'white';
}

/** "5 min + 3 s", "90 s", "No clock". */
export function clockLabel(clock: TimeControl | null): string {
	if (!clock) return 'No clock';
	const s = clock.initialMs / 1000;
	const base = s < 60 ? `${s} s` : `${+(s / 60).toFixed(2)} min`;
	const inc = clock.incrementMs / 1000;
	return inc ? `${base} + ${+inc.toFixed(2)} s` : base;
}

export interface TermRow {
	readonly key: 'sides' | 'clock' | 'aids' | AssistKey;
	readonly label: string;
	readonly value: string;
	/** Whether the shown terms differ here from the agreed ones. */
	readonly changed: boolean;
}

/** Who has an aid on: both players, one of them, or neither. */
function whoHas(terms: Terms, key: AssistKey, me: Role): 'both' | 'me' | 'friend' | 'none' {
	const mine = terms.aids[me][key];
	const theirs = terms.aids[other(me)][key];
	return mine && theirs ? 'both' : mine ? 'me' : theirs ? 'friend' : 'none';
}

/**
 * The terms as rows from `me`'s side: the sides, the clock, takebacks, and every other aid
 * either player has on in either set of terms, or one row saying there are none. Each row is
 * marked changed where `shown` differs from `agreed`.
 */
export function termRows(shown: Terms, agreed: Terms | null, me: Role, friend: string): TermRow[] {
	const base = agreed ?? shown;
	const sides = (t: Terms) => {
		const color = colorOf(t, me);
		return color === 'random' ? 'Random' : `You play ${capital(color)}`;
	};
	const aid = (t: Terms, key: AssistKey) => {
		const who = whoHas(t, key, me);
		if (key === 'takebacks')
			return {
				both: 'Ask the other player',
				me: 'Only you can ask',
				friend: `Only ${friend} can ask`,
				none: 'Off'
			}[who];
		return { both: 'On for both', me: 'Only you', friend: `Only ${friend}`, none: 'Off' }[who];
	};
	const row = (key: TermRow['key'], label: string, of: (t: Terms) => string): TermRow => {
		const value = of(shown);
		return { key, label, value, changed: value !== of(base) };
	};

	const rows = [
		row('sides', 'Sides', sides),
		row('clock', 'Clock', (t) => clockLabel(t.clock)),
		row('takebacks', ASSIST_LABELS.takebacks, (t) => aid(t, 'takebacks'))
	];
	const others = ASSIST_KEYS.filter(
		(key) =>
			key !== 'takebacks' && (whoHas(shown, key, me) !== 'none' || whoHas(base, key, me) !== 'none')
	);
	for (const key of others) rows.push(row(key, ASSIST_LABELS[key], (t) => aid(t, key)));
	if (others.length === 0) rows.push(row('aids', 'Aids', () => 'None'));
	return rows;
}

export interface LobbyView {
	/** The terms on screen: a proposal waiting for an answer, or the agreed terms. */
	readonly shown: Terms | null;
	/** Whose proposal is on screen, if any. */
	readonly pending: 'friend' | 'me' | null;
	/** Whether this side also has a proposal of its own waiting under the friend's. */
	readonly alsoMine: boolean;
	/** Whether both sides see the same agreed terms with nothing waiting, so Ready means something. */
	readonly settled: boolean;
}

export function lobbyView(state: LobbyState): LobbyView {
	const me = state.role;
	const mine = state.proposals[me];
	const theirs = state.proposals[other(me)];
	return {
		shown: theirs?.terms ?? mine?.terms ?? state.agreed?.terms ?? null,
		pending: theirs ? 'friend' : mine ? 'me' : null,
		alsoMine: !!theirs && !!mine,
		settled: !!state.peer && !!state.agreed && !mine && !theirs && !state.failure
	};
}

/**
 * What to call the friend: their name, or "Friend" for one who kept the name the app starts
 * with, which reads as this player's own.
 */
export function friendName(name: string | null | undefined): string {
	return !name || name === DEFAULT_SETTINGS.playerName ? 'Friend' : name;
}

/** The game with the friend's face and name on their side, for the lists of games to draw. */
export function dressFriend(game: GameRecord, face: OwnFace | null): GameRecord {
	for (const side of ['white', 'black'] as const) {
		const player = game[side];
		if (player.kind !== 'friend') continue;
		const name = friendName(player.name);
		if (name === player.name && (player.face || !face)) return game;
		return { ...game, [side]: { ...player, name, ...(face && !player.face ? { face } : {}) } };
	}
	return game;
}
