import { isUci } from '#lib/chess/position.ts';
import type { Color, EngineLine, Evaluation, Fen, Score, Uci } from '#lib/chess/types.ts';
import type { SearchLimit } from './index.ts';

export interface InfoLine {
	readonly multiPv: number;
	readonly line: EngineLine;
}

/**
 * Parses one `info` line into a line of play with its score from White's point of view.
 * Returns undefined for lines without a score and pv, and for lowerbound or upperbound
 * scores, which are aspiration-window guesses rather than results.
 */
export function parseInfo(text: string, turn: Color): InfoLine | undefined {
	if (!text.startsWith('info ')) return undefined;
	const tokens = text.split(' ');
	let depth: number | undefined;
	let multiPv = 1;
	let score: Score | undefined;
	let pv: Uci[] | undefined;
	for (let i = 1; i < tokens.length; i++) {
		switch (tokens[i]) {
			case 'depth':
				depth = Number(tokens[++i]);
				break;
			case 'multipv':
				multiPv = Number(tokens[++i]);
				break;
			case 'score': {
				const kind = tokens[++i];
				const value = Number(tokens[++i]);
				if (tokens[i + 1] === 'lowerbound' || tokens[i + 1] === 'upperbound') return undefined;
				if (kind === 'cp') score = { kind: 'cp', cp: turn === 'white' ? value : -value };
				else if (kind === 'mate') score = mateScore(value, turn);
				break;
			}
			case 'pv':
				pv = tokens.slice(i + 1).filter(isUci);
				i = tokens.length;
				break;
		}
	}
	if (depth === undefined || !score || !pv?.length) return undefined;
	return { multiPv, line: { score, pv, depth } };
}

/** A UCI `mate N` from the side to move: positive N means the side to move mates. */
function mateScore(n: number, turn: Color): Score {
	const other: Color = turn === 'white' ? 'black' : 'white';
	return { kind: 'mate', winner: n > 0 ? turn : other, moves: Math.abs(n) };
}

export function goCommand(limit: SearchLimit, searchMoves?: readonly Uci[]): string {
	const go = (() => {
		switch (limit.kind) {
			case 'depth':
				return `go depth ${limit.depth}${limit.nodes ? ` nodes ${limit.nodes}` : ''}`;
			case 'nodes':
				return `go nodes ${limit.nodes}`;
			case 'movetime':
				return `go movetime ${limit.ms}`;
			case 'infinite':
				return 'go infinite';
		}
	})();
	return searchMoves?.length ? `${go} searchmoves ${searchMoves.join(' ')}` : go;
}

/**
 * Collects the info lines of one search. Stockfish prints the lines of a MultiPV search as a
 * batch, best first; `snapshot` is the latest complete batch, so an update never mixes a
 * fresh best line with a missing second line.
 */
export class SearchLines {
	private readonly lines = new Map<number, EngineLine>();
	private complete: Evaluation | undefined;

	constructor(
		private readonly fen: Fen,
		private readonly turn: Color,
		/** How many lines Stockfish will print: the MultiPV capped by the number of moves. */
		private readonly expected: number
	) {}

	/** Feeds one engine line; returns the new snapshot when the line completes a batch. */
	push(text: string): Evaluation | undefined {
		const info = parseInfo(text, this.turn);
		if (!info || info.multiPv > this.expected) return undefined;
		this.lines.set(info.multiPv, info.line);
		if (info.multiPv !== this.expected) return undefined;
		this.complete = this.evaluation();
		return this.complete;
	}

	/** The latest complete batch, else the lines of the batch in progress, else nothing. */
	result(): Evaluation | undefined {
		return this.complete ?? (this.lines.has(1) ? this.evaluation() : undefined);
	}

	private evaluation(): Evaluation {
		const lines = [...this.lines.entries()].sort(([a], [b]) => a - b).map(([, line]) => line);
		const best = lines[0]!;
		return { fen: this.fen, depth: best.depth, score: best.score, lines };
	}
}
