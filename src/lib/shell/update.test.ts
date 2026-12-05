import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeWorker extends EventTarget {
	readonly posted: unknown[] = [];
	postMessage(message: unknown) {
		this.posted.push(message);
	}
}

class FakeRegistration extends EventTarget {
	waiting: FakeWorker | null = null;
	installing: FakeWorker | null = null;
	checks = 0;
	async update() {
		this.checks++;
	}
}

class FakeContainer extends EventTarget {
	controller: object | null = {};
	constructor(readonly registration: FakeRegistration) {
		super();
	}
	async getRegistration() {
		return this.registration;
	}
}

const message = (data: unknown) => Object.assign(new Event('message'), { data });

/** A page the service worker controls, or the first one it does not yet. */
async function page({ controlled = true, waiting = false } = {}) {
	const registration = new FakeRegistration();
	if (waiting) registration.waiting = new FakeWorker();
	const container = new FakeContainer(registration);
	if (!controlled) container.controller = null;
	const doc = Object.assign(new EventTarget(), { hidden: false });
	const reload = vi.fn();
	const assign = vi.fn();
	vi.stubGlobal('navigator', { serviceWorker: container });
	vi.stubGlobal('document', doc);
	vi.stubGlobal('location', { reload, assign });
	vi.resetModules();
	const { update } = await import('./update.svelte.ts');
	const stop = update.watch();
	await vi.advanceTimersByTimeAsync(0);
	return { update, registration, container, doc, reload, assign, stop };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(1_000_000);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('a new build', () => {
	it('is offered by its version once it waits behind the running one', async () => {
		const { update, registration, container, stop } = await page({ waiting: true });
		expect(update.ready).toBe(true);
		expect(registration.waiting!.posted).toEqual(['version']);
		container.dispatchEvent(message({ version: '1.2.3' }));
		expect(update.version).toBe('1.2.3');
		stop();
	});

	it('is not offered when it is the first build, which no page runs yet', async () => {
		const { update, stop } = await page({ controlled: false, waiting: true });
		expect(update.ready).toBe(false);
		stop();
	});

	it('is offered once it finishes installing', async () => {
		const { update, registration, stop } = await page();
		expect(update.ready).toBe(false);
		const worker = new FakeWorker();
		registration.installing = worker;
		registration.dispatchEvent(new Event('updatefound'));
		registration.installing = null;
		registration.waiting = worker;
		worker.dispatchEvent(new Event('statechange'));
		expect(update.ready).toBe(true);
		stop();
	});

	it('is looked for at start, every quarter hour, and on coming back after a minute', async () => {
		const { registration, doc, stop } = await page();
		expect(registration.checks).toBe(1);
		doc.dispatchEvent(new Event('visibilitychange'));
		expect(registration.checks).toBe(1);
		await vi.advanceTimersByTimeAsync(61_000);
		doc.dispatchEvent(new Event('visibilitychange'));
		expect(registration.checks).toBe(2);
		await vi.advanceTimersByTimeAsync(15 * 60_000);
		expect(registration.checks).toBe(3);
		stop();
		await vi.advanceTimersByTimeAsync(15 * 60_000);
		expect(registration.checks).toBe(3);
	});
});

describe('reload', () => {
	it('lets the waiting build take over, then reloads into it', async () => {
		const { update, registration, container, reload, stop } = await page({ waiting: true });
		update.reload();
		expect(registration.waiting!.posted).toContain('skip-waiting');
		expect(reload).not.toHaveBeenCalled();
		container.dispatchEvent(new Event('controllerchange'));
		expect(reload).toHaveBeenCalledOnce();
		stop();
	});

	it('reloads at once when no build waits', async () => {
		const { update, reload, stop } = await page();
		update.reload();
		expect(reload).toHaveBeenCalledOnce();
		stop();
	});

	it('opens the screen it is given in the new build, once it has taken over', async () => {
		const { update, registration, container, reload, assign, stop } = await page({
			waiting: true
		});
		update.reload('/puzzles');
		expect(registration.waiting!.posted).toContain('skip-waiting');
		expect(assign).not.toHaveBeenCalled();
		container.dispatchEvent(new Event('controllerchange'));
		expect(assign).toHaveBeenCalledExactlyOnceWith('/puzzles');
		expect(reload).not.toHaveBeenCalled();
		stop();
	});
});
