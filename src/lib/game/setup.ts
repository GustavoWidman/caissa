import type { Bot } from '#lib/bots/index.ts';
import { START_FEN } from '#lib/chess/position.ts';
import type { Color } from '#lib/chess/types.ts';
import {
	ASSIST_KEYS,
	newGameId,
	type AssistKey,
	type Assists,
	type GameRecord,
	type Player,
	type TimeControl
} from '#lib/store/index.ts';

export const TIME_CONTROLS: readonly {
	readonly id: string;
	readonly label: string;
	readonly control: TimeControl | null;
}[] = [
	{ id: 'none', label: 'None', control: null },
	{ id: '3+2', label: '3 + 2', control: { initialMs: 180_000, incrementMs: 2_000 } },
	{ id: '5+0', label: '5 min', control: { initialMs: 300_000, incrementMs: 0 } },
	{ id: '10+0', label: '10 min', control: { initialMs: 600_000, incrementMs: 0 } },
	{ id: '15+10', label: '15 + 10', control: { initialMs: 900_000, incrementMs: 10_000 } },
	{ id: '30+0', label: '30 min', control: { initialMs: 1_800_000, incrementMs: 0 } }
];

export const ASSIST_LABELS: Readonly<Record<AssistKey, string>> = {
	evalBar: 'Evaluation bar',
	annotations: 'Move badges',
	undefended: 'Undefended pieces',
	pinned: 'Pinned pieces',
	checkable: 'Checkable king',
	trapped: 'Trapped pieces',
	coach: 'Coach',
	hints: 'Hints',
	takebacks: 'Takebacks'
};

const only = (...keys: AssistKey[]): Assists =>
	Object.fromEntries(ASSIST_KEYS.map((key) => [key, keys.includes(key)])) as Assists;

export type PresetId = 'challenge' | 'friendly';

export const PRESETS: Readonly<Record<PresetId, Assists>> = {
	challenge: only(),
	friendly: only('coach', 'hints', 'takebacks')
};

/** The preset these assists match, or null for a custom set. */
export function presetOf(assists: Assists): PresetId | null {
	const same = (preset: Assists) => ASSIST_KEYS.every((key) => preset[key] === assists[key]);
	return same(PRESETS.challenge) ? 'challenge' : same(PRESETS.friendly) ? 'friendly' : null;
}

export const isUnaided = (assists: Assists): boolean => ASSIST_KEYS.every((key) => !assists[key]);

export interface NewGame {
	/** Null for two people on this device. */
	readonly bot: Bot | null;
	/** The colour of the player at the bottom of the board. */
	readonly color: Color;
	readonly timeControl: TimeControl | null;
	readonly assists: Assists;
	readonly playerName: string;
}

export function newGame({ bot, color, timeControl, assists, playerName }: NewGame): GameRecord {
	const now = Date.now();
	const me: Player = { kind: 'human', name: playerName };
	const opponent: Player = bot
		? { kind: 'bot', botId: bot.id, name: bot.name, rating: bot.rating }
		: { kind: 'human', name: 'Friend' };
	return {
		id: newGameId(),
		createdAt: now,
		updatedAt: now,
		deleted: false,
		white: color === 'white' ? me : opponent,
		black: color === 'white' ? opponent : me,
		startFen: START_FEN,
		moves: [],
		clocks: [],
		// Copies, so the record holds plain data whatever the caller passes, reactive state included.
		timeControl: timeControl && { ...timeControl },
		assists: { ...assists },
		takebacks: 0,
		hints: 0,
		result: null
	};
}
