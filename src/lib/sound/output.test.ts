import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./cues.ts', async (original) => ({
	...(await original<typeof import('./cues.ts')>()),
	renderSound: () => Promise.resolve([{} as AudioBuffer])
}));

/** An AudioContext as far as the sound module uses one, with WebKit's `interrupted` state. */
class FakeContext {
	static opened: FakeContext[] = [];
	state: 'running' | 'suspended' | 'interrupted' | 'closed' = 'running';
	/** Buffers started on it, the silence that unlocks it included. */
	started = 0;
	/** Whether `resume` starts it again; outside a gesture, iOS leaves it stopped. */
	resumes = false;
	readonly destination = {};
	readonly sampleRate = 48000;

	constructor() {
		FakeContext.opened.push(this);
	}

	createGain() {
		return { gain: { value: 1 }, connect: () => undefined };
	}

	createBuffer() {
		return {};
	}

	createBufferSource() {
		return { buffer: null, connect: () => undefined, start: () => void this.started++ };
	}

	resume() {
		if (this.resumes && this.state !== 'closed') this.state = 'running';
		return Promise.resolve();
	}

	close() {
		this.state = 'closed';
		return Promise.resolve();
	}
}

let page: EventTarget & { hidden: boolean };

beforeEach(() => {
	vi.resetModules();
	FakeContext.opened = [];
	page = Object.assign(new EventTarget(), { hidden: false });
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal('document', page);
	vi.stubGlobal('AudioContext', FakeContext);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

async function load() {
	const sound = await import('./index.ts');
	sound.unlockAudioOnGesture();
	return sound;
}

const tap = () => window.dispatchEvent(new Event('touchend'));

function background() {
	page.hidden = true;
	page.dispatchEvent(new Event('visibilitychange'));
	page.hidden = false;
	page.dispatchEvent(new Event('visibilitychange'));
}

describe('the audio output', () => {
	it('opens on the first gesture and stays open while it runs', async () => {
		const { playSound } = await load();
		await playSound('move');
		expect(FakeContext.opened).toHaveLength(0);
		tap();
		tap();
		expect(FakeContext.opened).toHaveLength(1);
		await playSound('move');
		expect(FakeContext.opened[0]!.started).toBe(2);
	});

	it('opens a fresh output on the first gesture after the app was in the background', async () => {
		const { playSound } = await load();
		tap();
		background();
		await playSound('move');
		tap();
		const [old, fresh] = FakeContext.opened;
		expect(old!.state).toBe('closed');
		expect(fresh).toBeDefined();
		await playSound('capture');
		expect(fresh!.started).toBe(2);
	});

	it('replaces an output iOS interrupted on the next gesture', async () => {
		await load();
		tap();
		FakeContext.opened[0]!.state = 'interrupted';
		tap();
		expect(FakeContext.opened).toHaveLength(2);
		expect(FakeContext.opened[0]!.state).toBe('closed');
	});

	it('drops a sound its stopped output cannot resume for, rather than play it late', async () => {
		const { playSound } = await load();
		tap();
		const ctx = FakeContext.opened[0]!;
		ctx.state = 'interrupted';
		await playSound('move');
		expect(ctx.started).toBe(1);
	});

	it('plays a sound once its output resumes in time', async () => {
		const { playSound } = await load();
		tap();
		const ctx = FakeContext.opened[0]!;
		ctx.state = 'suspended';
		ctx.resumes = true;
		await playSound('move');
		expect(ctx.started).toBe(2);
	});
});
