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
	readonly deleted: boolean;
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

/** The face the player picked for themselves. */
export interface OwnFace {
	readonly piece: FacePiece;
	/** The tile's OKLCH hue, 0 to 360. */
	readonly hue: number;
	readonly prop: FaceProp | null;
}

export interface Settings {
	readonly updatedAt: number;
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
	readonly drawKey: DrawKeyId;
	readonly autoQueen: boolean;
	readonly confirmResign: boolean;
	/** Typing a move on the keyboard plays it. */
	readonly typeMoves: boolean;
	readonly sound: { readonly enabled: boolean; readonly volume: number };
	/** The assists a new game starts with. */
	readonly assists: Assists;
}

/** A cached engine pass over one game. Derived data: a sync can skip it. */
export interface GameAnalysis {
	readonly gameId: GameId;
	/** Engine build and depth, so a stronger pass replaces a weaker one. */
	readonly engine: string;
	readonly depth: number;
	readonly evals: readonly Evaluation[];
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
	/** Erased: a tombstone, kept like a deleted game's so a merge does not bring it back. */
	readonly deleted: boolean;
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
		put(settings: Settings): Promise<void>;
	};
	readonly analyses: {
		get(id: GameId): Promise<GameAnalysis | undefined>;
		put(analysis: GameAnalysis): Promise<void>;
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
	 * over them, so a merge, newest `updatedAt` winning per puzzle, is all a sync needs.
	 */
	readonly puzzles: {
		get(id: PuzzleId): Promise<PuzzleRecord | undefined>;
		/** Newest first, tombstones excluded. */
		list(): Promise<PuzzleRecord[]>;
		put(record: PuzzleRecord): Promise<void>;
		/** Leaves a tombstone. */
		remove(id: PuzzleId): Promise<void>;
	};
	/** Everything but the analysis cache and the rooms, as JSON a later import or sync can read back. */
	exportAll(): Promise<string>;
	/** Merges an export into this device's data, newest `updatedAt` winning per record. */
	importAll(json: string): Promise<{ readonly games: number; readonly puzzles: number }>;
}

export { newGameId, openStore } from './db.ts';
export { ImportError } from './parse.ts';
