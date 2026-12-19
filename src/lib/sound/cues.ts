import { renderToBuffer, type BuiltinCue, type PlayOptions } from '@anaarsonist/ruido';
import { glass, synth, wood } from '@anaarsonist/ruido/themes';
import type { SoundThemeId } from '#lib/store/index.ts';

export type SoundKind =
	'move' | 'capture' | 'castle' | 'check' | 'promote' | 'premove' | 'illegal' | 'start' | 'end';

const THEMES = { wood, glass, synth } as const;

/** One of ruido's cues within a sound: how hard it is struck, how loud, how far tuned, how late. */
type Hit = { readonly cue: BuiltinCue } & Pick<
	PlayOptions,
	'emphasis' | 'volume' | 'pitch' | 'delay'
>;

/** A piece set down: the theme's tap, tuned below the tap of a button. */
const PIECE = -3;

/**
 * Every sound as ruido cues, so that a theme changes their material and keeps their shape. A
 * capture lands harder and with a click, castling sets down the king then the rook, a check rings
 * after the piece lands and a promotion chimes.
 */
const SOUNDS: Readonly<Record<SoundKind, readonly Hit[]>> = {
	move: [{ cue: 'tap', pitch: PIECE }],
	capture: [
		{ cue: 'tap', emphasis: 'strong', pitch: PIECE },
		{ cue: 'toggle', emphasis: 'subtle', volume: 0.5 }
	],
	castle: [
		{ cue: 'tap', pitch: PIECE },
		{ cue: 'tap', pitch: PIECE + 2, delay: 0.1 }
	],
	check: [
		{ cue: 'tap', emphasis: 'strong', pitch: PIECE },
		{ cue: 'warning', emphasis: 'subtle', delay: 0.03 }
	],
	promote: [
		{ cue: 'tap', pitch: PIECE },
		{ cue: 'success', emphasis: 'subtle', delay: 0.04 }
	],
	premove: [{ cue: 'select', emphasis: 'subtle' }],
	illegal: [{ cue: 'error', emphasis: 'subtle' }],
	start: [{ cue: 'notify', emphasis: 'subtle' }],
	end: [{ cue: 'notify', emphasis: 'strong' }]
};

export const SOUND_KINDS = Object.keys(SOUNDS) as SoundKind[];

/**
 * Takes rendered of the sounds a game plays on nearly every move. Ruido varies a cue's pitch and
 * force on each render, so a run of moves does not repeat one sample.
 */
const TAKES: Partial<Record<SoundKind, number>> = { move: 4, capture: 3 };

/**
 * Silence each hit is rendered after and trimmed of. A render starts a fresh ruido output, which
 * plays its first tens of milliseconds quieter: a tap there comes out some 15 dB below the same
 * tap later on.
 */
const LEAD = 0.2;

/**
 * Lifts ruido's cues, mixed for interface taps, to a board's level: a move plays at about -18 dB
 * in its loudest 50 ms, and no sound in any theme clips.
 */
const GAIN = 1.8;

/** The renders of a sound's hits laid over each other as one buffer, the lead cut off. */
function mix(hits: readonly AudioBuffer[]): AudioBuffer {
	const { numberOfChannels, sampleRate } = hits[0]!;
	const lead = Math.round(LEAD * sampleRate);
	const length = Math.max(...hits.map((hit) => hit.length)) - lead;
	const out = new AudioBuffer({ numberOfChannels, sampleRate, length });
	for (let channel = 0; channel < numberOfChannels; channel++) {
		const into = out.getChannelData(channel);
		for (const hit of hits) {
			const from = hit.getChannelData(channel);
			for (let i = lead; i < from.length; i++)
				into[i - lead] = (into[i - lead] ?? 0) + (from[i] ?? 0) * GAIN;
		}
	}
	return out;
}

/** The takes of a sound in a theme, rendered at the output's sample rate. */
export function renderSound(
	kind: SoundKind,
	theme: SoundThemeId,
	sampleRate: number
): Promise<AudioBuffer[]> {
	const hit = ({ cue, delay = 0, ...options }: Hit) =>
		renderToBuffer(cue, { ...options, delay: LEAD + delay, theme: THEMES[theme], sampleRate });
	const take = async () => mix(await Promise.all(SOUNDS[kind].map(hit)));
	return Promise.all(Array.from({ length: TAKES[kind] ?? 1 }, take));
}
