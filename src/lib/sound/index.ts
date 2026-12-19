import { castlingSide } from 'chessops/chess';
import { moveOf, play, positionOf } from '#lib/chess/position.ts';
import type { Fen, Uci } from '#lib/chess/types.ts';
import type { SoundThemeId } from '#lib/store/index.ts';
import { settings } from '#lib/store/settings.svelte.ts';
import { SOUND_KINDS, renderSound, type SoundKind } from './cues.ts';

export type { SoundKind };

interface Output {
	readonly ctx: AudioContext;
	readonly master: GainNode;
}

let output: Output | undefined;
/**
 * Set while the page is hidden. iOS interrupts a backgrounded app's audio, and a context it
 * interrupted can stay silent even once it reports running again.
 */
let stale = false;

/** Every sound of the theme last played, rendered as soon as an output or a sound needs it. */
let bank:
	| { readonly theme: SoundThemeId; readonly sounds: Map<SoundKind, Promise<AudioBuffer[]>> }
	| undefined;

function soundsOf(theme: SoundThemeId, sampleRate: number) {
	if (bank?.theme !== theme)
		bank = {
			theme,
			sounds: new Map(SOUND_KINDS.map((kind) => [kind, renderSound(kind, theme, sampleRate)]))
		};
	return bank.sounds;
}

const running = (ctx: AudioContext) => ctx.state === 'running';

/** A new audio output, unlocked the way iOS requires: by a buffer played inside the gesture. */
function open(): Output {
	const ctx = new AudioContext({ latencyHint: 'interactive' });
	const master = ctx.createGain();
	master.connect(ctx.destination);
	const silent = ctx.createBufferSource();
	silent.buffer = ctx.createBuffer(1, 1, 22050);
	silent.connect(ctx.destination);
	silent.start();
	void ctx.resume().catch(() => undefined);
	return { ctx, master };
}

/**
 * Browsers, iOS above all, only start audio inside a user gesture, and iOS stops it whenever the
 * app goes to the background. Call once at startup: every tap or key press that finds no output,
 * one that is not running, or one left over from before the page was hidden opens a fresh one.
 */
export function unlockAudioOnGesture(): void {
	const wake = () => {
		if (output && !stale && running(output.ctx)) return;
		void output?.ctx.close().catch(() => undefined);
		output = open();
		stale = false;
		soundsOf(settings.current.sound.theme, output.ctx.sampleRate);
	};
	for (const e of ['pointerdown', 'keydown', 'touchend'] as const)
		window.addEventListener(e, wake, { capture: true, passive: true });
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) stale = true;
	});
}

/** How long a sound waits for its output to resume before it is dropped. */
const RESUME_MS = 100;

export async function playSound(kind: SoundKind): Promise<void> {
	const { enabled, volume, theme } = settings.current.sound;
	if (!enabled || !output) return;
	const { ctx, master } = output;
	const takes = soundsOf(theme, ctx.sampleRate).get(kind)!;
	// A sound started on an output that stays stopped would play late, with every other one, once
	// a gesture wakes it, so it is dropped instead.
	if (!running(ctx)) {
		await Promise.race([
			ctx.resume().catch(() => undefined),
			new Promise((done) => setTimeout(done, RESUME_MS))
		]);
		if (!running(ctx)) return;
	}
	const src = ctx.createBufferSource();
	const all = await takes;
	src.buffer = all[Math.floor(Math.random() * all.length)]!;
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
