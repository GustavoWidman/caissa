/**
 * How two versions of one record become one: this device's (`local`) and the account's
 * (`remote`). Each rule is pure, and each kind of record has one, in `merge`. A tie goes to
 * the account's version, so every device settles on the same one.
 */
import type {
	Assists,
	GameRecord,
	PuzzleRecord,
	SettingsPath,
	SettingsRecord,
	StoredGame,
	StoredPuzzle
} from '#lib/store/index.ts';
import { ASSIST_KEYS } from '#lib/store/index.ts';
import { SETTINGS_PATHS, readPath, same, takePath } from '#lib/store/records.ts';

/** A game merges into one version, or conflicts and waits for the player to keep one side. */
export type MergedGame =
	{ readonly kind: 'merged'; readonly game: StoredGame } | { readonly kind: 'conflict' };

export const merge = {
	game(local: StoredGame, remote: StoredGame): MergedGame {
		if (local.deleted || remote.deleted) return { kind: 'merged', game: deletion(local, remote) };
		const line = lineOf(local, remote);
		if (!line) return { kind: 'conflict' };
		const updatedAt = Math.max(local.updatedAt, remote.updatedAt);
		return { kind: 'merged', game: { ...line, ...joinHelp(local, remote), updatedAt } };
	},

	/** Of the live versions, the earlier result wins: only a puzzle's first attempt is rated. */
	puzzle(local: StoredPuzzle, remote: StoredPuzzle): StoredPuzzle {
		if (local.deleted || remote.deleted) return deletion(local, remote);
		return firstResult(local, remote);
	},

	/**
	 * Field by field against `base`, the copy both sides last shared, or null before the first
	 * sync. A field only one side changed takes that side's value. A field both changed takes
	 * the later change.
	 */
	settings(
		base: SettingsRecord | null,
		local: SettingsRecord,
		remote: SettingsRecord
	): SettingsRecord {
		let settings = remote.settings;
		const times: Partial<Record<SettingsPath, number>> = {};
		for (const path of SETTINGS_PATHS) {
			const side = settingsSide(path, base, local, remote);
			settings = takePath(settings, side.settings, path);
			const at = side.times[path];
			if (at !== undefined) times[path] = at;
		}
		return { settings, times };
	}
} as const;

/**
 * When either version is a deletion: a deletion beats a change made before it, and a change
 * made after it beats the deletion.
 */
function deletion<V extends { readonly deleted: boolean; readonly updatedAt: number }>(
	local: V,
	remote: V
): V {
	if (local.updatedAt !== remote.updatedAt)
		return local.updatedAt > remote.updatedAt ? local : remote;
	return local.deleted ? local : remote;
}

/**
 * The side whose moves, clocks and result the merged game keeps, or undefined for a conflict.
 * A longer game wins when it plays on from every move of a shorter one that has no result.
 * With equal moves, a side with a result wins over one without.
 */
function lineOf(local: GameRecord, remote: GameRecord): GameRecord | undefined {
	if (playsOn(local, remote)) return local;
	if (playsOn(remote, local)) return remote;
	if (!same(local.moves, remote.moves)) return undefined;
	if (same(local.result, remote.result) || local.result === null) return remote;
	return remote.result === null ? local : undefined;
}

function playsOn(longer: GameRecord, shorter: GameRecord): boolean {
	return (
		shorter.result === null &&
		longer.moves.length > shorter.moves.length &&
		shorter.moves.every((move, i) => longer.moves[i] === move)
	);
}

/**
 * The record of help from both versions: an assist on in either stays on, and the larger
 * count of hints and takebacks stands. A game either device played with help stays unrated.
 */
export function joinHelp(
	a: GameRecord,
	b: GameRecord
): Pick<GameRecord, 'assists' | 'aids' | 'hints' | 'takebacks'> {
	const aids =
		a.aids && b.aids
			? { white: either(a.aids.white, b.aids.white), black: either(a.aids.black, b.aids.black) }
			: (a.aids ?? b.aids);
	return {
		assists: either(a.assists, b.assists),
		...(aids ? { aids } : {}),
		hints: Math.max(a.hints, b.hints),
		takebacks: Math.max(a.takebacks, b.takebacks)
	};
}

function either(a: Assists, b: Assists): Assists {
	return Object.fromEntries(ASSIST_KEYS.map((key) => [key, a[key] || b[key]])) as Assists;
}

function firstResult(local: PuzzleRecord, remote: PuzzleRecord): PuzzleRecord {
	if (local.result && remote.result) return local.result.at < remote.result.at ? local : remote;
	if (local.result || remote.result) return local.result ? local : remote;
	return local.updatedAt > remote.updatedAt ? local : remote;
}

function settingsSide(
	path: SettingsPath,
	base: SettingsRecord | null,
	local: SettingsRecord,
	remote: SettingsRecord
): SettingsRecord {
	const changed = (side: SettingsRecord) =>
		base === null || !same(readPath(side.settings, path), readPath(base.settings, path));
	if (changed(local) !== changed(remote)) return changed(local) ? local : remote;
	return (local.times[path] ?? 0) > (remote.times[path] ?? 0) ? local : remote;
}
