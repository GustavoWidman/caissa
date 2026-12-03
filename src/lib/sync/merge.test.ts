import { describe, expect, it } from 'vitest';
import type { GameResult, Uci } from '#lib/chess/types.ts';
import { played, puzzleAt } from '#lib/puzzles/fixtures.ts';
import type { PuzzleId } from '#lib/puzzles/index.ts';
import { DEFAULT_ASSISTS, DEFAULT_SETTINGS } from '#lib/store/defaults.ts';
import { game } from '#lib/store/fixtures.ts';
import type {
	GameId,
	GameRecord,
	SettingsRecord,
	SettingsTimes,
	StoredGame,
	SyncedSettings
} from '#lib/store/index.ts';
import { playerRating } from '#lib/store/rating.ts';
import { syncedOf, tombstone } from '#lib/store/records.ts';
import { merge } from './merge.ts';

const MATE: GameResult = { winner: 'white', termination: 'checkmate' };
const RESIGNED: GameResult = { winner: 'black', termination: 'resignation' };
const OPENING = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6'] as Uci[];
const MATED = [...OPENING, 'h5f7'] as Uci[];

const live = (overrides: Parameters<typeof game>[0]) => game({ result: null, ...overrides });

function merged(local: StoredGame, remote: StoredGame): StoredGame {
	const out = merge.game(local, remote);
	if (out.kind !== 'merged') throw new Error('expected the game to merge');
	return out.game;
}

/** The merge of two live games, which stays live. */
function joined(local: GameRecord, remote: GameRecord): GameRecord {
	const out = merged(local, remote);
	if (out.deleted) throw new Error('expected a live game');
	return out;
}

describe('games', () => {
	it('keeps an assist turned on without a move beside a checkmate, so the game stays unrated', () => {
		const assisted = live({
			id: 'g',
			moves: OPENING,
			assists: { ...DEFAULT_ASSISTS, coach: false, hints: false, takebacks: false, evalBar: true },
			updatedAt: 5
		});
		const mated = live({
			id: 'g',
			moves: MATED,
			assists: { ...DEFAULT_ASSISTS, coach: false, hints: false, takebacks: false },
			result: MATE,
			updatedAt: 4
		});
		expect(playerRating([mated]).games).toBe(1);

		for (const out of [joined(assisted, mated), joined(mated, assisted)]) {
			expect(out).toMatchObject({ moves: MATED, result: MATE, updatedAt: 5 });
			expect(out.assists.evalBar).toBe(true);
			expect(playerRating([out]).games).toBe(0);
		}
	});

	it('conflicts when one side resigned and the other played one more move', () => {
		const resigned = live({ id: 'g', moves: OPENING, result: RESIGNED });
		const playedOn = live({ id: 'g', moves: MATED });
		expect(merge.game(resigned, playedOn)).toEqual({ kind: 'conflict' });
		expect(merge.game(playedOn, resigned)).toEqual({ kind: 'conflict' });
	});

	it('conflicts on two different results at the same move', () => {
		const a = live({ id: 'g', moves: OPENING, result: RESIGNED });
		const b = live({ id: 'g', moves: OPENING, result: { winner: null, termination: 'agreement' } });
		expect(merge.game(a, b)).toEqual({ kind: 'conflict' });
	});

	it('conflicts when the moves part ways', () => {
		const a = live({ id: 'g', moves: ['e2e4', 'e7e5'] as Uci[] });
		const b = live({ id: 'g', moves: ['e2e4', 'c7c5'] as Uci[] });
		expect(merge.game(a, b)).toEqual({ kind: 'conflict' });
	});

	it('takes the moves and clocks of the side that played on', () => {
		const short = live({ id: 'g', moves: OPENING.slice(0, 2), clocks: [9, 8] });
		const long = live({ id: 'g', moves: OPENING, clocks: [9, 8, 7, 6, 5, 4] });
		expect(merged(short, long)).toMatchObject({ moves: OPENING, clocks: [9, 8, 7, 6, 5, 4] });
		expect(merged(long, short)).toMatchObject({ moves: OPENING, clocks: [9, 8, 7, 6, 5, 4] });
	});

	it('takes the result of the side that has one, at the same moves', () => {
		const open = live({ id: 'g', moves: OPENING });
		const over = live({ id: 'g', moves: OPENING, result: RESIGNED });
		expect(joined(open, over).result).toEqual(RESIGNED);
		expect(joined(over, open).result).toEqual(RESIGNED);
	});

	it('joins the record of help: assists and each side aids on in either, the most hints and takebacks', () => {
		const off = { ...DEFAULT_ASSISTS, coach: false, hints: false, takebacks: false };
		const a = live({
			id: 'g',
			assists: { ...off, pinned: true },
			aids: { white: { ...off, evalBar: true }, black: off },
			hints: 3,
			takebacks: 0
		});
		const b = live({
			id: 'g',
			assists: { ...off, coach: true },
			aids: { white: off, black: { ...off, trapped: true } },
			hints: 1,
			takebacks: 2
		});
		expect(merged(a, b)).toMatchObject({
			assists: { ...off, pinned: true, coach: true },
			aids: { white: { ...off, evalBar: true }, black: { ...off, trapped: true } },
			hints: 3,
			takebacks: 2
		});
	});

	it('meets its own write unchanged', () => {
		const mine = live({ id: 'g', moves: MATED, result: MATE });
		expect(merged(mine, { ...mine })).toEqual(mine);
	});
});

describe('deletions', () => {
	const id = 'g' as GameId;

	it('beat a change made before them', () => {
		const changed = live({ id, updatedAt: 5 });
		const deleted = tombstone(id, 9);
		expect(merged(changed, deleted)).toEqual(deleted);
		expect(merged(deleted, changed)).toEqual(deleted);
	});

	it('lose to a change made after them', () => {
		const deleted = tombstone(id, 5);
		const changed = live({ id, updatedAt: 9 });
		expect(merged(changed, deleted)).toEqual(changed);
		expect(merged(deleted, changed)).toEqual(changed);
	});

	it('keep a puzzle erased after it was solved on another device', () => {
		const solved = played(puzzleAt('p', 1500), true, 5);
		const erased = tombstone('p' as PuzzleId, 9);
		expect(merge.puzzle(solved, erased)).toEqual(erased);
		expect(merge.puzzle(erased, solved)).toEqual(erased);
	});

	it('give way to a puzzle played after the erase', () => {
		const erased = tombstone('p' as PuzzleId, 5);
		const later = played(puzzleAt('p', 1500), false, 9);
		expect(merge.puzzle(erased, later)).toEqual(later);
	});
});

describe('puzzles', () => {
	const puzzle = puzzleAt('p', 1500);

	it('keeps the earlier result', () => {
		const first = played(puzzle, false, 3);
		const second = played(puzzle, true, 8);
		expect(merge.puzzle(first, second)).toEqual(first);
		expect(merge.puzzle(second, first)).toEqual(first);
	});

	it('keeps a result over a later version without one', () => {
		const settled = played(puzzle, true, 3);
		const open = played(puzzle, null, 8, { progress: 1 });
		expect(merge.puzzle(open, settled)).toEqual(settled);
		expect(merge.puzzle(settled, open)).toEqual(settled);
	});
});

describe('settings', () => {
	const BASE = syncedOf(DEFAULT_SETTINGS);
	const record = (settings: Partial<SyncedSettings>, times: SettingsTimes): SettingsRecord => ({
		settings: { ...BASE, ...settings },
		times
	});
	const base = record({}, {});

	it('keeps the later change to each field two devices both changed', () => {
		const phone = record({ theme: 'dark', board: 'blue' }, { theme: 10, board: 30 });
		const laptop = record({ theme: 'light', board: 'walnut' }, { theme: 20, board: 15 });
		const expected = record({ theme: 'light', board: 'blue' }, { theme: 20, board: 30 });
		expect(merge.settings(base, phone, laptop)).toEqual(expected);
		expect(merge.settings(base, laptop, phone)).toEqual(expected);
	});

	it('keeps an assist turned on on one device and another turned off on the other', () => {
		const phone = record(
			{ assists: { ...DEFAULT_ASSISTS, evalBar: true } },
			{ 'assists.evalBar': 10 }
		);
		const laptop = record(
			{ assists: { ...DEFAULT_ASSISTS, hints: false } },
			{ 'assists.hints': 20 }
		);
		const out = merge.settings(base, phone, laptop);
		expect(out.settings.assists).toEqual({ ...DEFAULT_ASSISTS, evalBar: true, hints: false });
		expect(out.times).toEqual({ 'assists.evalBar': 10, 'assists.hints': 20 });
	});

	it('keeps a change only one side made, however late the other side last changed that field', () => {
		const synced = record({ board: 'brown' }, { board: 50 });
		const mine = record({ board: 'slate' }, { board: 40 });
		expect(merge.settings(synced, mine, synced).settings.board).toBe('slate');
		expect(merge.settings(synced, synced, mine).settings.board).toBe('slate');
	});

	it('takes the later change to each field before the first sync', () => {
		const mine = record({ playerName: 'Ana', pieces: 'gioco' }, { playerName: 7 });
		const theirs = record({ playerName: 'Bo', pieces: 'maestro' }, { playerName: 3 });
		expect(merge.settings(null, mine, theirs).settings).toMatchObject({
			playerName: 'Ana',
			pieces: 'maestro'
		});
	});
});
