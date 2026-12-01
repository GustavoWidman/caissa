import { castlingSide } from 'chessops/chess';
import { moveOf, play, positionOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import { settings } from '#lib/store/settings.svelte.ts';
import { SOUND_KINDS, renderSound, type SoundKind } from './synth.ts';

export type { SoundKind };

let ctx: AudioContext | undefined;
let master: GainNode | undefined;
const buffers = new Map<SoundKind, Promise<AudioBuffer>>();

/**
 * Browsers, iOS above all, only start audio inside a user gesture. Call once at startup: the
 * first tap or key press opens the audio context and renders every sound.
 */
export function unlockAudioOnGesture(): void {
	const events = ['pointerdown', 'keydown', 'touchend'] as const;
	const unlock = () => {
		for (const e of events) window.removeEventListener(e, unlock, true);
		ctx ??= new AudioContext({ latencyHint: 'interactive' });
		master = ctx.createGain();
		master.connect(ctx.destination);
		void ctx.resume();
		// iOS unlocks on a buffer played inside the gesture.
		const silent = ctx.createBufferSource();
		silent.buffer = ctx.createBuffer(1, 1, 22050);
		silent.connect(ctx.destination);
		silent.start();
		for (const kind of SOUND_KINDS) buffers.set(kind, renderSound(kind));
	};
	for (const e of events) window.addEventListener(e, unlock, { capture: true, passive: true });
}

export async function playSound(kind: SoundKind): Promise<void> {
	const { enabled, volume } = settings.current.sound;
	const buffer = buffers.get(kind);
	if (!enabled || !ctx || !master || !buffer) return;
	if (ctx.state === 'suspended') await ctx.resume();
	const src = ctx.createBufferSource();
	src.buffer = await buffer;
	master.gain.value = volume;
	src.connect(master);
	src.start();
}

/** The sound for a legal move: check first, then promotion, castling, capture. */
export function soundForMove(fenBefore: Fen, uci: Uci): SoundKind {
	const pos = positionOf(fenBefore);
	const move = moveOf(pos, uci);
	if (!move) return 'illegal';
	if (positionOf(play(fenBefore, uci)).isCheck()) return 'check';
	if (move.promotion) return 'promote';
	if (castlingSide(pos, move)) return 'castle';
	const role = pos.board.getRole(move.from);
	const captures = pos.board.occupied.has(move.to) || (role === 'pawn' && move.to === pos.epSquare);
	return captures ? 'capture' : 'move';
}
