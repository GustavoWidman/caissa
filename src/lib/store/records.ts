import type { PuzzleId } from '#lib/puzzles/index.ts';
import {
	ASSIST_KEYS,
	type AssistKey,
	type GameId,
	type RecordKey,
	type RecordRef,
	type Settings,
	type SettingsPatch,
	type SettingsPath,
	type SyncedSettings,
	type Tombstone
} from './index.ts';

export function recordKey(ref: RecordRef): RecordKey {
	return (ref.kind === 'settings' ? 'settings:settings' : `${ref.kind}:${ref.id}`) as RecordKey;
}

export const SETTINGS_RECORD = recordKey({ kind: 'settings' });

/** The record a key names. */
export function refOf(key: RecordKey): RecordRef {
	const colon = key.indexOf(':');
	const kind = key.slice(0, colon);
	const id = key.slice(colon + 1);
	if (kind === 'game') return { kind, id: id as GameId };
	if (kind === 'puzzle') return { kind, id: id as PuzzleId };
	return { kind: 'settings' };
}

/** Reads a key that crossed a boundary, such as a message from another tab. */
export function parseRecordKey(value: unknown): RecordKey | undefined {
	if (typeof value !== 'string') return undefined;
	const colon = value.indexOf(':');
	const kind = value.slice(0, colon);
	const id = value.slice(colon + 1);
	if (kind === 'settings') return id === 'settings' ? (value as RecordKey) : undefined;
	return (kind === 'game' || kind === 'puzzle') && id !== '' ? (value as RecordKey) : undefined;
}

export function tombstone<Id extends string>(id: Id, updatedAt: number): Tombstone<Id> {
	return { id, deleted: true, updatedAt };
}

/** Whether two values of plain data, such as two results or two faces, hold the same. */
export function same(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
	const x = a as Record<string, unknown>;
	const y = b as Record<string, unknown>;
	const keys = Object.keys(x);
	return keys.length === Object.keys(y).length && keys.every((k) => same(x[k], y[k]));
}

const PATHS = {
	playerName: true,
	face: true,
	theme: true,
	board: true,
	pieces: true,
	coordinates: true,
	showLegalMoves: true,
	highlightLastMove: true,
	animation: true,
	celebrateBrilliant: true,
	premoves: true,
	autoQueen: true,
	confirmResign: true,
	typeMoves: true,
	'assists.evalBar': true,
	'assists.annotations': true,
	'assists.undefended': true,
	'assists.pinned': true,
	'assists.checkable': true,
	'assists.trapped': true,
	'assists.coach': true,
	'assists.hints': true,
	'assists.takebacks': true
} as const satisfies Record<SettingsPath, true>;

/** Every field a settings merge counts on its own. */
export const SETTINGS_PATHS = Object.keys(PATHS) as readonly SettingsPath[];

type TopPath = Exclude<keyof SyncedSettings, 'assists'>;

const assistOf = (path: SettingsPath): AssistKey | undefined =>
	path.startsWith('assists.') ? (path.slice('assists.'.length) as AssistKey) : undefined;

export function readPath(settings: SyncedSettings, path: SettingsPath): unknown {
	const assist = assistOf(path);
	return assist ? settings.assists[assist] : settings[path as TopPath];
}

/** `into`, with the field at `path` taken from `from`. */
export function takePath<S extends SyncedSettings>(
	into: S,
	from: SyncedSettings,
	path: SettingsPath
): S {
	const assist = assistOf(path);
	if (assist) return { ...into, assists: { ...into.assists, [assist]: from.assists[assist] } };
	return { ...into, [path]: from[path as TopPath] };
}

export function syncedOf(settings: Settings): SyncedSettings {
	const { updatedAt: _, drawKey: __, sound: ___, ...synced } = settings;
	return synced;
}

/** The fields whose values differ between two copies of the settings. */
export function changedPaths(a: SyncedSettings, b: SyncedSettings): SettingsPath[] {
	return SETTINGS_PATHS.filter((path) => !same(readPath(a, path), readPath(b, path)));
}

/**
 * The part of `patch` that changes `settings`, assist by assist. A screen that passes every
 * assist it shows changes only the ones that differ, so the others keep whatever another
 * device or tab gave them.
 */
export function settingsChange(
	settings: Settings,
	patch: Partial<Omit<Settings, 'updatedAt'>>
): SettingsPatch {
	const change: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(patch)) {
		if (key === 'updatedAt' || value === undefined) continue;
		if (key === 'assists') {
			const assists = ASSIST_KEYS.filter(
				(k) => (value as Settings['assists'])[k] !== settings.assists[k]
			);
			if (assists.length)
				change.assists = Object.fromEntries(
					assists.map((k) => [k, (value as Settings['assists'])[k]])
				);
		} else if (!same(settings[key as keyof Settings], value)) change[key] = value;
	}
	return change as SettingsPatch;
}

export function applySettings(settings: Settings, patch: SettingsPatch, at: number): Settings {
	return {
		...settings,
		...patch,
		assists: { ...settings.assists, ...patch.assists },
		updatedAt: at
	};
}
