/**
 * Every sound is built from two voices: a knock (a filtered noise tick over a short, falling
 * sine, like a piece set down on wood) and a chime (a soft mallet tone with a marimba-like
 * overtone). Each recipe renders once into an AudioBuffer.
 */

export type SoundKind =
	| 'move'
	| 'capture'
	| 'castle'
	| 'check'
	| 'promote'
	| 'premove'
	| 'illegal'
	| 'start'
	| 'end'
	| 'lowTime'
	| 'notify';

type Ctx = BaseAudioContext;

interface Knock {
	readonly at: number;
	/** Body pitch in Hz. Lower sounds heavier. */
	readonly pitch: number;
	/** Centre of the noise click in Hz. Higher sounds harder. */
	readonly click: number;
	readonly gain: number;
}

function envelope(ctx: Ctx, out: AudioNode, at: number, peak: number, decay: number): GainNode {
	const g = ctx.createGain();
	g.gain.setValueAtTime(0, at);
	g.gain.linearRampToValueAtTime(peak, at + 0.002);
	g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
	g.connect(out);
	return g;
}

function noise(ctx: Ctx, seconds: number): AudioBuffer {
	const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
	const data = buffer.getChannelData(0);
	// A fixed LCG keeps every render identical.
	let seed = 12345;
	for (let i = 0; i < data.length; i++) {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		data[i] = (seed / 0x3fffffff - 1) * (1 - i / data.length);
	}
	return buffer;
}

function knock(ctx: Ctx, out: AudioNode, { at, pitch, click, gain }: Knock) {
	const src = ctx.createBufferSource();
	src.buffer = noise(ctx, 0.05);
	const band = ctx.createBiquadFilter();
	band.type = 'bandpass';
	band.frequency.value = click;
	band.Q.value = 1.4;
	src.connect(band).connect(envelope(ctx, out, at, gain * 0.9, 0.04));
	src.start(at);

	const body = ctx.createOscillator();
	body.type = 'sine';
	body.frequency.setValueAtTime(pitch * 1.6, at);
	body.frequency.exponentialRampToValueAtTime(pitch, at + 0.025);
	body.connect(envelope(ctx, out, at, gain * 0.75, 0.09));
	body.start(at);
	body.stop(at + 0.12);

	const wood = ctx.createOscillator();
	wood.type = 'triangle';
	wood.frequency.value = pitch * 2.76;
	wood.connect(envelope(ctx, out, at, gain * 0.18, 0.035));
	wood.start(at);
	wood.stop(at + 0.06);
}

function chime(ctx: Ctx, out: AudioNode, at: number, freq: number, gain: number, decay = 0.6) {
	const partials: readonly [ratio: number, level: number, decay: number][] = [
		[1, 1, decay],
		[3.93, 0.22, decay * 0.3],
		[9.2, 0.05, decay * 0.12]
	];
	for (const [ratio, level, d] of partials) {
		const osc = ctx.createOscillator();
		osc.type = 'sine';
		osc.frequency.value = freq * ratio;
		osc.connect(envelope(ctx, out, at, gain * level, d));
		osc.start(at);
		osc.stop(at + d + 0.02);
	}
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880;
const B5 = 987.77;
const C6 = 1046.5;
const D6 = 1174.66;
const E6 = 1318.51;

const RECIPES: Readonly<
	Record<SoundKind, { seconds: number; peak?: number; draw: (c: Ctx, o: AudioNode) => void }>
> = {
	move: {
		seconds: 0.2,
		draw: (c, o) => knock(c, o, { at: 0, pitch: 210, click: 1700, gain: 0.9 })
	},
	capture: {
		seconds: 0.25,
		draw: (c, o) => {
			knock(c, o, { at: 0, pitch: 175, click: 2600, gain: 1 });
			knock(c, o, { at: 0.03, pitch: 270, click: 3300, gain: 0.5 });
		}
	},
	castle: {
		seconds: 0.3,
		draw: (c, o) => {
			knock(c, o, { at: 0, pitch: 200, click: 1700, gain: 0.85 });
			knock(c, o, { at: 0.1, pitch: 225, click: 1900, gain: 0.8 });
		}
	},
	check: {
		seconds: 0.7,
		draw: (c, o) => {
			knock(c, o, { at: 0, pitch: 210, click: 1800, gain: 0.85 });
			chime(c, o, 0.025, A5, 0.2, 0.55);
		}
	},
	promote: {
		seconds: 0.8,
		draw: (c, o) => {
			knock(c, o, { at: 0, pitch: 210, click: 1800, gain: 0.85 });
			chime(c, o, 0.04, G5, 0.16, 0.45);
			chime(c, o, 0.13, D6, 0.16, 0.6);
		}
	},
	premove: {
		peak: 0.3,
		seconds: 0.15,
		draw: (c, o) => knock(c, o, { at: 0, pitch: 320, click: 2600, gain: 0.45 })
	},
	illegal: {
		seconds: 0.3,
		draw: (c, o) => {
			knock(c, o, { at: 0, pitch: 120, click: 650, gain: 0.7 });
			knock(c, o, { at: 0.09, pitch: 105, click: 550, gain: 0.6 });
		}
	},
	start: {
		seconds: 1.3,
		draw: (c, o) => {
			chime(c, o, 0, C5, 0.26, 0.8);
			chime(c, o, 0.12, G5, 0.24, 1.1);
		}
	},
	end: {
		seconds: 1.8,
		draw: (c, o) => {
			chime(c, o, 0, G5, 0.24, 0.7);
			chime(c, o, 0.14, E5, 0.24, 0.8);
			chime(c, o, 0.28, C5, 0.28, 1.4);
		}
	},
	lowTime: {
		peak: 0.4,
		seconds: 0.5,
		draw: (c, o) => {
			chime(c, o, 0, E6, 0.15, 0.2);
			chime(c, o, 0.17, B5, 0.15, 0.25);
		}
	},
	notify: {
		seconds: 1,
		draw: (c, o) => {
			chime(c, o, 0, C6, 0.18, 0.6);
			chime(c, o, 0.09, E6, 0.15, 0.75);
		}
	}
};

export const SOUND_KINDS = Object.keys(RECIPES) as SoundKind[];

const SAMPLE_RATE = 44100;

export async function renderSound(kind: SoundKind): Promise<AudioBuffer> {
	const { seconds, peak = 0.55, draw } = RECIPES[kind];
	const ctx = new OfflineAudioContext(1, Math.ceil(SAMPLE_RATE * seconds), SAMPLE_RATE);
	// A gentle low-pass and compressor keep every sound soft and the same loudness.
	const soften = ctx.createBiquadFilter();
	soften.type = 'lowpass';
	soften.frequency.value = 6000;
	const limit = ctx.createDynamicsCompressor();
	limit.threshold.value = -10;
	soften.connect(limit).connect(ctx.destination);
	draw(ctx, soften);
	const buffer = await ctx.startRendering();
	// Recipes differ in raw loudness; scale each to its peak so they sit together.
	const data = buffer.getChannelData(0);
	let max = 0;
	for (const x of data) max = Math.max(max, Math.abs(x));
	if (max > 0) for (let i = 0; i < data.length; i++) data[i] = (data[i] ?? 0) * (peak / max);
	return buffer;
}
