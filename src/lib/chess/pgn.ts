import { makeFen } from 'chessops/fen';
import {
	ChildNode,
	defaultGame,
	makeComment,
	emptyHeaders,
	makePgn,
	parsePgn,
	startingPosition,
	type PgnNodeData
} from 'chessops/pgn';
import { makeSanAndPlay, parseSan } from 'chessops/san';
import type { NormalMove } from 'chessops';
import type { GameRecord, Player } from '#lib/store/index.ts';
import { START_FEN, moveOf, positionOf, uciOf } from './position.ts';
import type { Fen, GameResult, Uci } from './types.ts';

export interface PgnGame {
	readonly startFen: Fen;
	readonly moves: readonly Uci[];
	readonly headers: ReadonlyMap<string, string>;
}

export type PgnError =
	/** No game: neither headers nor moves. */
	| { readonly kind: 'empty' }
	/** The FEN header does not describe a legal position. */
	| { readonly kind: 'position'; readonly fen: string }
	/** The move at index `ply` of the mainline is not legal. */
	| { readonly kind: 'illegal-move'; readonly ply: number; readonly san: string };

export type PgnParse =
	{ readonly ok: true; readonly game: PgnGame } | { readonly ok: false; readonly error: PgnError };

export function pgnErrorMessage(error: PgnError): string {
	switch (error.kind) {
		case 'empty':
			return 'No game found.';
		case 'position':
			return 'The FEN in this PGN is not a legal position.';
		case 'illegal-move': {
			const number = Math.floor(error.ply / 2) + 1;
			return `Move ${number} (${error.san}) is not legal.`;
		}
	}
}

/**
 * Reads the first game of a PGN: its start position, its mainline as UCI and its headers.
 * Variations, comments and NAGs are dropped.
 */
export function fromPgn(text: string): PgnParse {
	const game = parsePgn(text, emptyHeaders)[0];
	const sans = game ? [...game.moves.mainline()].map((node) => node.san) : [];
	if (!game || (sans.length === 0 && game.headers.size === 0))
		return { ok: false, error: { kind: 'empty' } };
	const start = startingPosition(game.headers);
	if (start.isErr)
		return { ok: false, error: { kind: 'position', fen: game.headers.get('FEN') ?? '' } };
	const startFen = makeFen(start.value.toSetup()) as Fen;
	const pos = positionOf(startFen);
	const moves: Uci[] = [];
	for (const [ply, san] of sans.entries()) {
		const move = parseSan(pos, san);
		if (!move || !('from' in move)) return { ok: false, error: { kind: 'illegal-move', ply, san } };
		moves.push(uciOf(pos, move));
		pos.play(move);
	}
	return { ok: true, game: { startFen, moves, headers: game.headers } };
}

const RESULT = (result: GameResult | null): string =>
	!result || result.termination === 'aborted' || result.termination === 'error'
		? '*'
		: result.winner === null
			? '1/2-1/2'
			: result.winner === 'white'
				? '1-0'
				: '0-1';

const DRAWN_BY: Partial<Record<GameResult['termination'], string>> = {
	stalemate: 'stalemate',
	insufficient: 'insufficient material',
	threefold: 'repetition',
	'fifty-move': 'the 50-move rule',
	agreement: 'agreement',
	timeout: 'timeout against insufficient material'
};

const WON_BY: Partial<Record<GameResult['termination'], string>> = {
	checkmate: 'by checkmate',
	resignation: 'by resignation',
	timeout: 'on time',
	abandoned: 'as the opponent left'
};

function termination(game: GameRecord): string {
	const { result } = game;
	if (!result) return 'Unterminated';
	if (result.termination === 'aborted') return 'Game aborted';
	if (result.termination === 'error') return 'Game ended by a connection error';
	if (result.winner === null) return `Game drawn by ${DRAWN_BY[result.termination] ?? 'agreement'}`;
	const winner = result.winner === 'white' ? game.white : game.black;
	return `${winner.name} won ${WON_BY[result.termination] ?? 'by resignation'}`;
}

const pad = (n: number) => String(n).padStart(2, '0');

function pgnDate(ms: number): string {
	const date = new Date(ms);
	return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

const elo = (player: Player) => (player.kind === 'bot' ? String(player.rating) : undefined);

/** A game as PGN, with `[%clk]` comments when the game was timed. */
export function toPgn(game: GameRecord): string {
	const headers = new Map<string, string>();
	const set = (key: string, value: string | undefined) => value && headers.set(key, value);
	set('Event', 'Casual game');
	set('Site', 'caissa');
	set('Date', pgnDate(game.createdAt));
	set('Round', '-');
	set('White', game.white.name);
	set('Black', game.black.name);
	set('Result', RESULT(game.result));
	set('WhiteElo', elo(game.white));
	set('BlackElo', elo(game.black));
	const tc = game.timeControl;
	set('TimeControl', tc ? `${tc.initialMs / 1000}+${tc.incrementMs / 1000}` : '-');
	set('Termination', termination(game));
	return writePgn(headers, game.startFen, game.moves, game.clocks);
}

/** A line of moves as PGN, for a position studied outside a game. */
export function lineToPgn(startFen: Fen, moves: readonly Uci[]): string {
	return writePgn(new Map([['Result', '*']]), startFen, moves, []);
}

function writePgn(
	headers: Map<string, string>,
	startFen: Fen,
	moves: readonly Uci[],
	clocks: readonly number[]
): string {
	if (startFen !== START_FEN) {
		headers.set('SetUp', '1');
		headers.set('FEN', startFen);
	}
	const pgn = defaultGame<PgnNodeData>(() => headers);
	const pos = positionOf(startFen);
	let node = pgn.moves;
	for (const [ply, uci] of moves.entries()) {
		const move = moveOf(pos, uci) as NormalMove;
		const san = makeSanAndPlay(pos, move);
		const clock = clocks[ply];
		const child = new ChildNode<PgnNodeData>({
			san,
			comments: clock === undefined ? undefined : [makeComment({ clock: Math.floor(clock / 1000) })]
		});
		node.children.push(child);
		node = child;
	}
	return makePgn(pgn);
}
