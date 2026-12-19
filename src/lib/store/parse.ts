import type { BotId } from '#lib/bots/roster.ts';
import { isUci, parseFenText } from '#lib/chess/position.ts';
import type { GameResult, Termination } from '#lib/chess/types.ts';
import { FACE_PIECES, FACE_PROPS } from '#lib/faces/render.ts';
import type { Puzzle, PuzzleId } from '#lib/puzzles/index.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import {
	ASSIST_KEYS,
	type Assists,
	type BoardThemeId,
	type DrawKeyId,
	type GameId,
	type GameRecord,
	type OwnFace,
	type PieceSetId,
	type Player,
	type PuzzleRecord,
	type RecordSync,
	type Settings,
	type SettingsRecord,
	type SettingsTimes,
	type SoundThemeId,
	type StoredGame,
	type StoredPuzzle,
	type TimeControl
} from './index.ts';
import { SETTINGS_PATHS, parseRecordKey, syncedOf, tombstone } from './records.ts';

/**
 * The export file. `version` changes whenever a field changes meaning, so an older app
 * refuses a file it would misread instead of guessing. Version 2 writes a deleted record as
 * its id, `deleted` and `updatedAt` alone.
 */
export const EXPORT_FORMAT = 'caissa';
export const EXPORT_VERSION = 2;

export interface ExportFile {
	readonly format: typeof EXPORT_FORMAT;
	readonly version: number;
	readonly exportedAt: number;
	readonly games: readonly StoredGame[];
	readonly settings: Settings;
	/** Absent from a file written before puzzles. */
	readonly puzzles: readonly StoredPuzzle[];
}

/** An import that was refused. `path` names the first field that failed, such as `games[3].moves[12]`. */
export class ImportError extends Error {
	override readonly name = 'ImportError';
	readonly path: string;

	constructor(path: string, problem: string) {
		super(`${path || 'file'}: ${problem}`);
		this.path = path;
	}
}

type Fields = Readonly<Record<string, unknown>>;

function object(value: unknown, path: string): Fields {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new ImportError(path, 'expected an object');
	}
	return value as Fields;
}

function array(value: unknown, path: string): readonly unknown[] {
	if (!Array.isArray(value)) throw new ImportError(path, 'expected an array');
	return value;
}

function string(value: unknown, path: string): string {
	if (typeof value !== 'string') throw new ImportError(path, 'expected a string');
	return value;
}

function number(value: unknown, path: string): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new ImportError(path, 'expected a number');
	}
	return value;
}

function count(value: unknown, path: string): number {
	const n = number(value, path);
	if (!Number.isInteger(n) || n < 0) throw new ImportError(path, 'expected a whole number');
	return n;
}

function boolean(value: unknown, path: string): boolean {
	if (typeof value !== 'boolean') throw new ImportError(path, 'expected true or false');
	return value;
}

function oneOf<T extends string>(value: unknown, path: string, options: Record<T, true>): T {
	if (typeof value !== 'string' || !Object.hasOwn(options, value)) {
		throw new ImportError(path, `expected one of ${Object.keys(options).join(', ')}`);
	}
	return value as T;
}

const TERMINATIONS: Record<Termination, true> = {
	checkmate: true,
	resignation: true,
	timeout: true,
	stalemate: true,
	insufficient: true,
	threefold: true,
	'fifty-move': true,
	agreement: true,
	aborted: true,
	abandoned: true,
	error: true
};
const SOUND_THEMES: Record<SoundThemeId, true> = { wood: true, glass: true, synth: true };
const BOARDS: Record<BoardThemeId, true> = {
	green: true,
	brown: true,
	blue: true,
	slate: true,
	walnut: true
};
const PIECES: Record<PieceSetId, true> = {
	staunty: true,
	tatiana: true,
	gioco: true,
	cardinal: true,
	maestro: true,
	cburnett: true
};

const DRAW_KEYS: Record<DrawKeyId, true> = {
	alt: true,
	ctrl: true,
	shift: true,
	meta: true,
	off: true
};

const FACE_PIECE_SET: Record<string, true> = Object.fromEntries(FACE_PIECES.map((p) => [p, true]));
const FACE_PROP_SET: Record<string, true> = Object.fromEntries(FACE_PROPS.map((p) => [p, true]));

function ownFace(value: unknown, path: string): OwnFace {
	const v = object(value, path);
	const hue = number(v.hue, `${path}.hue`);
	return {
		piece: oneOf(v.piece, `${path}.piece`, FACE_PIECE_SET) as OwnFace['piece'],
		hue: ((hue % 360) + 360) % 360,
		prop:
			v.prop === null || v.prop === undefined
				? null
				: (oneOf(v.prop, `${path}.prop`, FACE_PROP_SET) as OwnFace['prop'])
	};
}

function pieceSet(value: unknown, path: string): PieceSetId {
	const name = string(value, path);
	return Object.hasOwn(PIECES, name) ? (name as PieceSetId) : DEFAULT_SETTINGS.pieces;
}

function player(value: unknown, path: string): Player {
	const v = object(value, path);
	const name = string(v.name, `${path}.name`);
	if (v.kind === 'human') return { kind: 'human', name };
	if (v.kind === 'friend')
		return v.face === undefined
			? { kind: 'friend', name }
			: { kind: 'friend', name, face: ownFace(v.face, `${path}.face`) };
	if (v.kind === 'bot') {
		return {
			kind: 'bot',
			botId: string(v.botId, `${path}.botId`) as BotId,
			name,
			rating: number(v.rating, `${path}.rating`)
		};
	}
	throw new ImportError(`${path}.kind`, 'expected human, bot or friend');
}

function timeControl(value: unknown, path: string): TimeControl | null {
	if (value === null) return null;
	const v = object(value, path);
	return {
		initialMs: count(v.initialMs, `${path}.initialMs`),
		incrementMs: count(v.incrementMs, `${path}.incrementMs`)
	};
}

function assists(value: unknown, path: string, fallback?: Assists): Assists {
	const v = object(value, path);
	const out: Record<string, boolean> = {};
	for (const key of ASSIST_KEYS) {
		out[key] =
			v[key] === undefined ? (fallback?.[key] ?? false) : boolean(v[key], `${path}.${key}`);
	}
	return out as Assists;
}

function result(value: unknown, path: string): GameResult | null {
	if (value === null) return null;
	const v = object(value, path);
	const winner = v.winner;
	if (winner !== null && winner !== 'white' && winner !== 'black') {
		throw new ImportError(`${path}.winner`, 'expected white, black or null');
	}
	return { winner, termination: oneOf(v.termination, `${path}.termination`, TERMINATIONS) };
}

function id(value: unknown, path: string): string {
	const text = string(value, path);
	if (text === '') throw new ImportError(path, 'expected a non-empty id');
	return text;
}

function live(value: unknown, path: string): false {
	if (value !== false) throw new ImportError(path, 'expected false');
	return false;
}

/** A game, or what is left of a deleted one. A file of version 1 kept the whole game. */
export function parseStoredGame(value: unknown, path: string): StoredGame {
	const v = object(value, path);
	if (v.deleted !== true) return parseGame(v, path);
	return tombstone(id(v.id, `${path}.id`) as GameId, number(v.updatedAt, `${path}.updatedAt`));
}

export function parseGame(value: unknown, path: string): GameRecord {
	const v = object(value, path);
	const startFen = parseFenText(string(v.startFen, `${path}.startFen`));
	if (!startFen) throw new ImportError(`${path}.startFen`, 'expected a legal position');
	return {
		id: id(v.id, `${path}.id`) as GameId,
		createdAt: number(v.createdAt, `${path}.createdAt`),
		updatedAt: number(v.updatedAt, `${path}.updatedAt`),
		deleted: live(v.deleted, `${path}.deleted`),
		white: player(v.white, `${path}.white`),
		black: player(v.black, `${path}.black`),
		startFen,
		moves: moves(v.moves, `${path}.moves`),
		clocks: array(v.clocks, `${path}.clocks`).map((c, i) => number(c, `${path}.clocks[${i}]`)),
		timeControl: timeControl(v.timeControl, `${path}.timeControl`),
		assists: assists(v.assists, `${path}.assists`),
		...(v.aids === undefined
			? {}
			: {
					aids: {
						white: assists(object(v.aids, `${path}.aids`).white, `${path}.aids.white`),
						black: assists(object(v.aids, `${path}.aids`).black, `${path}.aids.black`)
					}
				}),
		takebacks: count(v.takebacks, `${path}.takebacks`),
		hints: count(v.hints, `${path}.hints`),
		result: result(v.result, `${path}.result`)
	};
}

function moves(value: unknown, path: string) {
	return array(value, path).map((m, i) => {
		const uci = string(m, `${path}[${i}]`);
		if (!isUci(uci)) throw new ImportError(`${path}[${i}]`, 'expected a UCI move');
		return uci;
	});
}

function puzzle(value: unknown, path: string): Puzzle {
	const v = object(value, path);
	const fen = parseFenText(string(v.fen, `${path}.fen`));
	if (!fen) throw new ImportError(`${path}.fen`, 'expected a legal position');
	const line = moves(v.moves, `${path}.moves`);
	if (line.length < 2) throw new ImportError(`${path}.moves`, 'expected two moves or more');
	return {
		id: id(v.id, `${path}.id`) as PuzzleId,
		fen,
		moves: line,
		rating: number(v.rating, `${path}.rating`),
		deviation: number(v.deviation, `${path}.deviation`),
		themes: array(v.themes, `${path}.themes`).map((t, i) => string(t, `${path}.themes[${i}]`))
	};
}

/** A puzzle record, or what is left of an erased one. A file of version 1 kept the whole record. */
export function parseStoredPuzzle(value: unknown, path: string): StoredPuzzle {
	const v = object(value, path);
	if (v.deleted !== true) return parsePuzzleRecord(v, path);
	const named = v.id === undefined ? object(v.puzzle, `${path}.puzzle`).id : v.id;
	return tombstone(id(named, `${path}.id`) as PuzzleId, number(v.updatedAt, `${path}.updatedAt`));
}

export function parsePuzzleRecord(value: unknown, path: string): PuzzleRecord {
	const v = object(value, path);
	const p = puzzle(v.puzzle, `${path}.puzzle`);
	const progress = count(v.progress, `${path}.progress`);
	if (progress > p.moves.length) throw new ImportError(`${path}.progress`, 'past the last move');
	const result =
		v.result === null
			? null
			: (() => {
					const r = object(v.result, `${path}.result`);
					return {
						win: boolean(r.win, `${path}.result.win`),
						at: number(r.at, `${path}.result.at`)
					};
				})();
	return {
		puzzle: p,
		createdAt: number(v.createdAt, `${path}.createdAt`),
		updatedAt: number(v.updatedAt, `${path}.updatedAt`),
		deleted: live(v.deleted, `${path}.deleted`),
		theme: v.theme === null ? null : string(v.theme, `${path}.theme`),
		progress,
		result,
		done: boolean(v.done, `${path}.done`)
	};
}

/**
 * Fields the record lacks, as when an older version wrote it, take their defaults. Fields it
 * has must be valid.
 */
export function parseSettings(value: unknown, path: string): Settings {
	const v = object(value, path);
	const d = DEFAULT_SETTINGS;
	const field = <T>(key: keyof Settings, parse: (x: unknown, p: string) => T, fallback: T): T =>
		v[key] === undefined ? fallback : parse(v[key], `${path}.${key}`);
	const sound = field('sound', object, {});
	return {
		updatedAt: field('updatedAt', number, d.updatedAt),
		playerName: field('playerName', string, d.playerName),
		face: field('face', ownFace, d.face),
		theme: field(
			'theme',
			(x, p) => oneOf(x, p, { system: true, dark: true, light: true }),
			d.theme
		),
		board: field('board', (x, p) => oneOf(x, p, BOARDS), d.board),
		pieces: field('pieces', pieceSet, d.pieces),
		coordinates: field('coordinates', boolean, d.coordinates),
		showLegalMoves: field('showLegalMoves', boolean, d.showLegalMoves),
		highlightLastMove: field('highlightLastMove', boolean, d.highlightLastMove),
		animation: field(
			'animation',
			(x, p) => oneOf(x, p, { off: true, fast: true, normal: true, slow: true }),
			d.animation
		),
		celebrateBrilliant: field('celebrateBrilliant', boolean, d.celebrateBrilliant),
		premoves: field('premoves', boolean, d.premoves),
		drawKey: field('drawKey', (x, p) => oneOf(x, p, DRAW_KEYS), d.drawKey),
		autoQueen: field('autoQueen', boolean, d.autoQueen),
		confirmResign: field('confirmResign', boolean, d.confirmResign),
		typeMoves: field('typeMoves', boolean, d.typeMoves),
		sound: {
			enabled:
				sound.enabled === undefined
					? d.sound.enabled
					: boolean(sound.enabled, `${path}.sound.enabled`),
			volume:
				sound.volume === undefined ? d.sound.volume : number(sound.volume, `${path}.sound.volume`),
			theme:
				sound.theme === undefined
					? d.sound.theme
					: oneOf(sound.theme, `${path}.sound.theme`, SOUND_THEMES)
		},
		assists: field('assists', (x, p) => assists(x, p, d.assists), d.assists)
	};
}

/** The settings as they sync. A field of the times this version does not know is dropped. */
export function parseSettingsRecord(value: unknown, path: string): SettingsRecord {
	const v = object(value, path);
	const raw = object(v.times, `${path}.times`);
	const times: Record<string, number> = {};
	for (const field of SETTINGS_PATHS)
		if (raw[field] !== undefined) times[field] = number(raw[field], `${path}.times.${field}`);
	return {
		settings: syncedOf(parseSettings(v.settings, `${path}.settings`)),
		times: times as SettingsTimes
	};
}

export function parseExport(json: string): ExportFile {
	let raw: unknown;
	try {
		raw = JSON.parse(json);
	} catch {
		throw new ImportError('', 'not JSON');
	}
	const v = object(raw, '');
	if (v.format !== EXPORT_FORMAT) throw new ImportError('format', 'not a caissa export');
	const version = count(v.version, 'version');
	if (version > EXPORT_VERSION) {
		throw new ImportError('version', 'written by a newer version of caissa');
	}
	return {
		format: EXPORT_FORMAT,
		version,
		exportedAt: number(v.exportedAt, 'exportedAt'),
		games: array(v.games, 'games').map((g, i) => parseStoredGame(g, `games[${i}]`)),
		settings: parseSettings(v.settings, 'settings'),
		puzzles:
			v.puzzles === undefined
				? []
				: array(v.puzzles, 'puzzles').map((p, i) => parseStoredPuzzle(p, `puzzles[${i}]`))
	};
}

export function parseRecordSync(value: unknown, path: string): RecordSync {
	const v = object(value, path);
	const key = parseRecordKey(v.key);
	if (!key) throw new ImportError(`${path}.key`, 'expected a record key');
	return {
		key,
		rev: v.rev === null ? null : count(v.rev, `${path}.rev`),
		change: count(v.change, `${path}.change`),
		pushed: count(v.pushed, `${path}.pushed`)
	};
}
