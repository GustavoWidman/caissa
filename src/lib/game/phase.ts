import type { Color, GameResult, Uci } from '#lib/chess/types.ts';
import type { CoachNote } from '#lib/coach/index.ts';
import type { MoveClass } from '#lib/review/index.ts';

/** Who the game is waiting on. */
export type Phase =
	/** A human's turn. In a game between two people on one device, either colour's. */
	| { readonly kind: 'human' }
	/** The bot is choosing its move; the human may premove. */
	| { readonly kind: 'bot' }
	/** The other player, on their own device, is choosing their move; the human may premove. */
	| { readonly kind: 'remote' }
	/** Paused after the human's blunder or miss, until they retry or continue. */
	| {
			readonly kind: 'coach';
			readonly note: CoachNote;
			readonly move: Uci;
			readonly moveClass: MoveClass;
	  }
	| { readonly kind: 'over'; readonly result: GameResult };

export type GameEvent =
	| {
			readonly type: 'humanMoved';
			/** How the move ended the game, if it did. */
			readonly outcome: GameResult | null;
			/** Who answers the move: a bot, a remote player, or the human again on this device. */
			readonly reply: 'bot' | 'remote' | null;
	  }
	| { readonly type: 'botMoved'; readonly outcome: GameResult | null }
	| { readonly type: 'remoteMoved'; readonly outcome: GameResult | null }
	| {
			readonly type: 'coachFlagged';
			readonly note: CoachNote;
			readonly move: Uci;
			readonly moveClass: MoveClass;
	  }
	/** Undo the flagged move and play again. */
	| { readonly type: 'retry' }
	/** Keep the flagged move and let the bot answer. */
	| { readonly type: 'continue' }
	/** Moves were taken back; `remote` when it is then the remote player's turn. */
	| { readonly type: 'takeback'; readonly remote?: boolean }
	| { readonly type: 'resign'; readonly color: Color }
	| {
			readonly type: 'timeout';
			readonly color: Color;
			/** Whether the other side has mating material; without it the game is drawn. */
			readonly opponentCanWin: boolean;
	  }
	| { readonly type: 'drawAgreed' }
	| { readonly type: 'abort' }
	/** A player claimed the game because the other stayed away through their own turn. */
	| { readonly type: 'abandoned'; readonly winner: Color }
	/** The remote player's app sent something impossible. */
	| { readonly type: 'failed' };

type EventType = GameEvent['type'];

const ACCEPTS: Readonly<Record<Phase['kind'], ReadonlySet<EventType>>> = {
	human: new Set([
		'humanMoved',
		'takeback',
		'resign',
		'timeout',
		'drawAgreed',
		'abort',
		'abandoned',
		'failed'
	]),
	bot: new Set([
		'botMoved',
		'coachFlagged',
		'takeback',
		'resign',
		'timeout',
		'drawAgreed',
		'abort'
	]),
	remote: new Set([
		'remoteMoved',
		'takeback',
		'resign',
		'timeout',
		'drawAgreed',
		'abort',
		'abandoned',
		'failed'
	]),
	coach: new Set(['retry', 'continue', 'resign', 'abort']),
	over: new Set()
};

const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');

/** The next phase, or the same object when the phase does not accept the event. */
export function transition(phase: Phase, event: GameEvent): Phase {
	if (!ACCEPTS[phase.kind].has(event.type)) return phase;
	switch (event.type) {
		case 'humanMoved':
			if (event.outcome) return { kind: 'over', result: event.outcome };
			return { kind: event.reply ?? 'human' };
		case 'botMoved':
		case 'remoteMoved':
			return event.outcome ? { kind: 'over', result: event.outcome } : { kind: 'human' };
		case 'coachFlagged':
			return { kind: 'coach', note: event.note, move: event.move, moveClass: event.moveClass };
		case 'retry':
			return { kind: 'human' };
		case 'takeback':
			return { kind: event.remote ? 'remote' : 'human' };
		case 'continue':
			return { kind: 'bot' };
		case 'resign':
			return { kind: 'over', result: { winner: other(event.color), termination: 'resignation' } };
		case 'timeout':
			return {
				kind: 'over',
				result: {
					winner: event.opponentCanWin ? other(event.color) : null,
					termination: 'timeout'
				}
			};
		case 'drawAgreed':
			return { kind: 'over', result: { winner: null, termination: 'agreement' } };
		case 'abort':
			return { kind: 'over', result: { winner: null, termination: 'aborted' } };
		case 'abandoned':
			return { kind: 'over', result: { winner: event.winner, termination: 'abandoned' } };
		case 'failed':
			return { kind: 'over', result: { winner: null, termination: 'error' } };
	}
}
