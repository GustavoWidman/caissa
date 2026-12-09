import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { START_MS, createEngine, createPool } from './browser.ts';

/**
 * A Stockfish worker that answers the UCI handshake, or, as one whose WebAssembly cannot get
 * its memory, never answers at all.
 */
class FakeWorker {
	/** Whether each worker made from now on answers, in order; the rest answer. */
	static answering: boolean[] = [];
	static made: FakeWorker[] = [];
	onmessage: ((event: { data: string }) => void) | null = null;
	onerror: ((event: { message: string }) => void) | null = null;
	terminated = false;
	readonly #answers = FakeWorker.answering.shift() ?? true;

	constructor() {
		FakeWorker.made.push(this);
	}

	postMessage(command: string) {
		const reply = { uci: 'uciok', isready: 'readyok' }[command];
		if (reply && this.#answers) queueMicrotask(() => this.onmessage?.({ data: reply }));
	}

	terminate() {
		this.terminated = true;
	}
}

beforeEach(() => {
	FakeWorker.answering = [];
	FakeWorker.made = [];
	vi.stubGlobal('Worker', FakeWorker);
	vi.stubGlobal('navigator', { hardwareConcurrency: 8, userAgent: 'test' });
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('createEngine', () => {
	it('fails when its worker never answers, and ends the worker', async () => {
		FakeWorker.answering = [false];
		const failed = expect(createEngine()).rejects.toThrow('engine failed to start');
		await vi.advanceTimersByTimeAsync(START_MS);
		await failed;
		expect(FakeWorker.made.map((w) => w.terminated)).toEqual([true]);
	});

	it('starts an engine that answers, which runs on past the start’s limit', async () => {
		const engine = await createEngine();
		await vi.advanceTimersByTimeAsync(START_MS);
		expect(FakeWorker.made.map((w) => w.terminated)).toEqual([false]);
		engine.dispose();
		expect(FakeWorker.made.map((w) => w.terminated)).toEqual([true]);
	});
});

describe('createPool', () => {
	it('fails when one engine fails to start, and ends the engines that did', async () => {
		FakeWorker.answering = [true, false, true];
		const failed = expect(createPool(3)).rejects.toThrow('engine failed to start');
		await vi.advanceTimersByTimeAsync(START_MS);
		await failed;
		expect(FakeWorker.made.map((w) => w.terminated)).toEqual([true, true, true]);
	});
});
