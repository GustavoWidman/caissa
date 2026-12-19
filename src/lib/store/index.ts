import type { BotId } from '#lib/bots/roster.ts';
import type { ByColor, Evaluation, Fen, GameResult, Uci } from '#lib/chess/types.ts';
import type { FacePiece, FaceProp } from '#lib/faces/render.ts';
import type { Kept, Role, Terms } from '#lib/online/index.ts';
import type { Puzzle, PuzzleId } from '#lib/puzzles/index.ts';

export type GameId = string & { readonly __brand: 'GameId' };

export type Player =
	| { readonly kind: 'human'; readonly name: string }
	| { readonly kind: 'bot'; readonly botId: BotId; readonly name: string; readonly rating: number }
	/** A friend playing from their own device, over the network, with the face they picked. */
	| { readonly kind: 'friend'; readonly name: string; readonly face?: OwnFace };

/** The help a game allows. Every key is a switch on the game screen. */
export const ASSIST_KEYS = [
	'evalBar',
	'annotations',
	'undefended',
	'pinned',
	'checkable',
	'trapped',
	'coach',
	'hints',
	'takebacks'
] as const;

export type AssistKey = (typeof ASSIST_KEYS)[number];

export type Assists = Readonly<Record<AssistKey, boolean>>;

export interface TimeControl {
	readonly initialMs: number;
	readonly incrementMs: number;
}

export interface GameRecord {
	readonly id: GameId;
	readonly createdAt: number;
	readonly updatedAt: number;
	readonly deleted: false;
	readonly white: Player;
	readonly black: Player;
	readonly startFen: Fen;
	readonly moves: readonly Uci[];
	/** The mover's remaining time after each move. Empty in untimed games. */
	readonly clocks: readonly number[];
	readonly timeControl: TimeControl | null;
	/** Every assist that was on at any point in the game. A game counts toward the rating only when all stayed off. */
	readonly assists: Assists;
	/**
	 * Each side's aids in a game against a friend over the network, as both agreed before the
	 * first move. `assists` holds this device's player's.
	 */
	readonly aids?: ByColor<Assists>;
	/** Takebacks and hints used. A game with either counts as assisted and leaves the rating alone. */
	readonly takebacks: number;
	readonly hints: number;
	/** Null while the game is in progress. */
	readonly result: GameResult | null;
}

export type BoardThemeId = 'green' | 'brown' | 'blue' | 'slate' | 'walnut';
export type PieceSetId = 'staunty' | 'tatiana' | 'gioco' | 'cardinal' | 'maestro' | 'cburnett';
/** The key that makes a left-button drag draw, the way a right-button drag does. */
export type DrawKeyId = 'alt' | 'ctrl' | 'shift' | 'meta' | 'off';
/** The material the sounds are made of: ruido's themes of the same names. */
export type SoundThemeId = 'wood' | 'glass' | 'synth';

/** The face the player picked for themselves. */
export interface OwnFace {
	readonly piece: FacePiece;
	/** The tile's OKLCH hue, 0 to 360. */
	readonly hue: number;
	readonly prop: FaceProp | null;
}

/** The settings every device of the player shares. */
export interface SyncedSettings {
	readonly playerName: string;
	readonly face: OwnFace;
	readonly theme: 'system' | 'dark' | 'light';
	readonly board: BoardThemeId;
	readonly pieces: PieceSetId;
	readonly coordinates: boolean;
	readonly showLegalMoves: boolean;
	readonly highlightLastMove: boolean;
	readonly animation: 'off' | 'fast' | 'normal' | 'slow';
	/** The board plays a short flourish when a move's badge shows it brilliant. */
	readonly celebrateBrilliant: boolean;
	readonly premoves: boolean;
	readonly autoQueen: boolean;
	readonly confirmResign: boolean;
	/** Typing a move on the keyboard plays it. */
	readonly typeMoves: boolean;
	/** The assists a new game starts with. */
	readonly assists: Assists;
}

/** The settings that stay on one device, which has its own speakers and keyboard. */
export interface DeviceSettings {
	readonly drawKey: DrawKeyId;
	readonly sound: {
		readonly enabled: boolean;
		readonly volume: number;
		readonly theme: SoundThemeId;
	};
}

export interface Settings extends SyncedSettings, DeviceSettings {
	readonly updatedAt: number;
}

/** A change to the settings. `assists` names only the assists that change. */
export type SettingsPatch = Partial<Omit<Settings, 'updatedAt' | 'assists'>> & {
	readonly assists?: Partial<Assists>;
};

/**
 * A field of the synced settings, as a merge counts them: each top-level field, and each
 * assist on its own.
 */
export type SettingsPath = Exclude<keyof SyncedSettings, 'assists'> | `assists.${AssistKey}`;

/** When each settings field last changed. A field missing from it never changed. */
export type SettingsTimes = Readonly<Partial<Record<SettingsPath, number>>>;

/** The settings as they sync: the shared fields, and when each last changed. */
export interface SettingsRecord {
	readonly settings: SyncedSettings;
	readonly times: SettingsTimes;
}

/** A cached engine pass over one game. Derived data: a sync can skip it. */
export interface GameAnalysis {
	readonly gameId: GameId;
	/** Engine build and depth, so a stronger pass replaces a weaker one. */
	readonly engine: string;
	readonly depth: number;
	/**
	 * One entry per position of the game from the start: its evaluation at `depth`, or null
	 * where that search has not finished yet.
	 */
	readonly evals: readonly (Evaluation | null)[];
}

/** A room for games against a friend on another device, kept so a reload picks it up. */
export interface RoomRecord {
	readonly room: string;
	/** The link's key, which never leaves this device but in the link itself. */
	readonly key: string;
	readonly role: Role;
	/** The host's opening terms. */
	readonly terms: Terms | null;
	/** What the match keeps for a reload; null before it first does. */
	readonly kept: Kept | null;
	readonly updatedAt: number;
}

/** A puzzle dealt to the player, kept from the moment it shows so that a reload resumes it. */
export interface PuzzleRecord {
	/** A copy of the puzzle, so the record stands without the shard it came from. */
	readonly puzzle: Puzzle;
	/** When it was dealt. */
	readonly createdAt: number;
	readonly updatedAt: number;
	readonly deleted: false;
	/** The theme being trained when it was dealt, or null for a mix. */
	readonly theme: string | null;
	/** How many of the puzzle's moves are on the board, the opponent's first included. */
	readonly progress: number;
	/**
	 * What the puzzle does to the puzzle rating, settled once: a loss at the first wrong move,
	 * hint or look at the solution, a win when it is solved without any. Null until then.
	 */
	readonly result: { readonly win: boolean; readonly at: number } | null;
	/** Whether the puzzle is over: solved, its solution shown, or left for the next one. */
	readonly done: boolean;
}

/** What is left of a deleted record, so that a merge does not bring the record back. */
export interface Tombstone<Id extends string> {
	readonly id: Id;
	readonly deleted: true;
	readonly updatedAt: number;
}

export type StoredGame = GameRecord | Tombstone<GameId>;
export type StoredPuzzle = PuzzleRecord | Tombstone<PuzzleId>;

/** The kinds of record that sync. */
export type SyncKind = 'game' | 'puzzle' | 'settings';

export type RecordRef =
	| { readonly kind: 'game'; readonly id: GameId }
	| { readonly kind: 'puzzle'; readonly id: PuzzleId }
	| { readonly kind: 'settings' };

/** A record's name across kinds, `<kind>:<id>`. The settings are `settings:settings`. */
export type RecordKey = string & { readonly __brand: 'RecordKey' };

/** What sync knows of one record. It is pending while `change` exceeds `pushed`. */
export interface RecordSync {
	readonly key: RecordKey;
	/**
	 * The account's version of the record, or null until the account holds it. 0 when the
	 * account held it in an earlier epoch, so a deletion of it still syncs.
	 */
	readonly rev: number | null;
	/** Counts the writes to the record on this device. */
	readonly change: number;
	/** The `change` last pushed to the account. */
	readonly pushed: number;
}

export interface SettingsSync {
	/** The settings as the account last held them: the base of a merge. Null before a sync. */
	readonly synced: SettingsRecord | null;
	/** When each synced field last changed on this device. */
	readonly times: SettingsTimes;
}

/** A record this device cannot read yet: it failed to decrypt, or a newer version wrote it. */
export interface SetAside {
	/** The record's name on the server. */
	readonly name: string;
	readonly rev: number;
	readonly blob: Uint8Array;
}

/** A game two devices went on with in ways that do not join. The player keeps one side. */
export interface GameConflict {
	readonly id: GameId;
	readonly local: GameRecord;
	readonly remote: GameRecord;
	/** The account's `rev` of `remote`. */
	readonly rev: number;
}

/** One version of a conflicting game: this device's, or the one the account holds. */
export type ConflictSide = 'local' | 'remote';

/** A record as it travels between devices. */
export type SyncRecord =
	| { readonly kind: 'game'; readonly value: StoredGame }
	| { readonly kind: 'puzzle'; readonly value: StoredPuzzle }
	| { readonly kind: 'settings'; readonly value: SettingsRecord };

/** The account this device syncs with. */
export interface SyncAccount {
	/** The 32-byte sync key, in base64url. Every other secret derives from it. */
	readonly key: string;
	/** The server's epoch for the account, or null before the first sync. */
	readonly epoch: string | null;
	/** The account's `seq` this device has read up to. */
	readonly seq: number;
	/** The last sync this device finished with the account, absent before the first. */
	readonly synced?: LastSync;
}

export interface LastSync {
	readonly at: number;
	/** What the account's records took on the server then, and the most they may take. */
	readonly bytes: number;
	readonly maxBytes: number;
}

/** The account's version of a record, opened. */
export interface Incoming {
	readonly key: RecordKey;
	/** The record's name on the server. */
	readonly name: string;
	readonly rev: number;
	readonly record: SyncRecord;
}

/** What this device holds of a record when the account's version arrives. */
export interface LocalRecord {
	/** Undefined when the device has never held the record. */
	readonly record: SyncRecord | undefined;
	readonly state: RecordSync | undefined;
	/** For the settings: the copy the account last held, the base of a merge. */
	readonly base: SettingsRecord | null;
	readonly conflict: GameConflict | undefined;
}

/** What the store does with a record once the account's version is weighed against its own. */
export interface Reconciled {
	/** The account's `rev` the record now builds on. */
	readonly rev: number;
	/** The record's new value on this device, when it changes. */
	readonly write?: SyncRecord;
	/** Whether this device's value still has to reach the account. */
	readonly pending: boolean;
	/** A conflict to save, or null to clear the record's conflict. */
	readonly conflict?: GameConflict | null;
}

/** Weighs the account's version of a record against this device's; undefined leaves it alone. */
export type Reconcile = (local: LocalRecord, incoming: Incoming) => Reconciled | undefined;

/** A record that waits to be pushed, with its value. */
export interface Outgoing {
	readonly state: RecordSync;
	readonly record: SyncRecord;
}

/** That the account holds `rev` of a record, and holds this device's value up to `change`. */
export interface Settled {
	readonly key: RecordKey;
	readonly rev: number | null;
	readonly change: number;
	/** The value pushed, which for the settings becomes the base of the next merge. */
	readonly record?: SyncRecord;
}

export interface Store {
	readonly games: {
		get(id: GameId): Promise<GameRecord | undefined>;
		/** Newest first, tombstones and games without moves excluded. */
		list(options?: { readonly limit?: number }): Promise<GameRecord[]>;
		/**
		 * A game without moves is not a game yet: putting one keeps nothing, and removes the
		 * copy of a game whose moves were all taken back.
		 */
		put(game: GameRecord): Promise<void>;
		/** Leaves a tombstone. */
		remove(id: GameId): Promise<void>;
	};
	readonly settings: {
		get(): Promise<Settings>;
		/** Applies the patch to the stored settings, field by field, and returns the result. */
		put(patch: SettingsPatch): Promise<Settings>;
	};
	readonly analyses: {
		get(id: GameId): Promise<GameAnalysis | undefined>;
		/** Stores what `change` makes of the stored analysis, read and written at once. */
		update(id: GameId, change: (stored: GameAnalysis | undefined) => GameAnalysis): Promise<void>;
	};
	/** Rooms stay on this device: an export leaves them out, keys and all. */
	readonly rooms: {
		get(room: string): Promise<RoomRecord | undefined>;
		/** Newest first. */
		list(): Promise<RoomRecord[]>;
		put(room: RoomRecord): Promise<void>;
		remove(room: string): Promise<void>;
	};
	/**
	 * Every puzzle dealt on this device, one record per puzzle. The puzzle rating is a replay
	 * over them.
	 */
	readonly puzzles: {
		get(id: PuzzleId): Promise<PuzzleRecord | undefined>;
		/** Newest first, tombstones excluded. */
		list(): Promise<PuzzleRecord[]>;
		put(record: PuzzleRecord): Promise<void>;
		/** Leaves a tombstone. */
		remove(id: PuzzleId): Promise<void>;
	};
	/** What sync keeps beside the records. */
	readonly sync: {
		readonly account: {
			get(): Promise<SyncAccount | undefined>;
			put(account: SyncAccount): Promise<void>;
		};
		/**
		 * Forgets the account, with the records set aside and the conflicts, which belong to it.
		 * The games, puzzles and settings stay on this device.
		 */
		signOut(): Promise<void>;
		/** Every record written on this device since it was last pushed. */
		pending(): Promise<RecordSync[]>;
		/** The pending records with their values. */
		outgoing(): Promise<Outgoing[]>;
		/**
		 * Applies the account's versions of records in one transaction, with what `reconcile`
		 * decides for each, and sets aside the ones this device cannot read. A record written
		 * here is not pending unless `reconcile` says so, and is announced. With `seq`, the same
		 * transaction saves it as the account's `seq` this device has read up to.
		 */
		receive(
			batch: {
				readonly incoming: readonly Incoming[];
				readonly unreadable: readonly SetAside[];
				readonly seq?: number;
			},
			reconcile: Reconcile
		): Promise<void>;
		/** Records what a push left on the account. */
		settle(settled: readonly Settled[]): Promise<void>;
		/**
		 * Starts over in a new epoch of the account: from `seq` 0, with no `rev` of the old one,
		 * nothing set aside, and every record on this device pending.
		 */
		restart(epoch: string): Promise<void>;
		settings(): Promise<SettingsSync>;
		readonly conflicts: {
			/**
			 * Each with `local` as this device holds the game now, which can be past the moves the
			 * conflict found.
			 */
			list(): Promise<GameConflict[]>;
			put(conflict: GameConflict): Promise<void>;
			remove(id: GameId): Promise<void>;
			/**
			 * Writes the version `keep` makes of a conflicting game, as `list` gives the conflict,
			 * clears the conflict, and leaves the game pending on the conflict's `rev`, in one
			 * transaction. Resolves to false, writing nothing, when the game has no conflict.
			 */
			resolve(id: GameId, keep: (conflict: GameConflict) => GameRecord): Promise<boolean>;
		};
		readonly setAside: {
			list(): Promise<SetAside[]>;
			put(record: SetAside): Promise<void>;
			remove(name: string): Promise<void>;
		};
	};
	/**
	 * Calls `listener` with the keys of the records each write changes, whether this tab or
	 * another made it. Returns the function that stops it.
	 */
	watch(listener: (keys: readonly RecordKey[]) => void): () => void;
	/**
	 * Deletes everything this device holds, the account included, and leaves no deletion to
	 * sync. Announces every game, puzzle and setting it removes.
	 */
	clear(): Promise<void>;
	/** Everything but the analysis cache and the rooms, as JSON a later import or sync can read back. */
	exportAll(): Promise<string>;
	/** Merges an export into this device's data, newest `updatedAt` winning per record. */
	importAll(json: string): Promise<{ readonly games: number; readonly puzzles: number }>;
}

export { newGameId, openStore } from './db.ts';
export { ImportError } from './parse.ts';
