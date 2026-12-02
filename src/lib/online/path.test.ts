import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RELAY_CLOSE, RelaySocket, type SocketLike } from './path.ts';

class FakeSocket implements SocketLike {
	binaryType: BinaryType = 'blob';
	readyState = 0;
	sent: (string | Uint8Array)[] = [];
	closedWith: number | null = null;
	onopen: ((event: Event) => void) | null = null;
	onclose: ((event: CloseEvent) => void) | null = null;
	onmessage: ((event: MessageEvent) => void) | null = null;
	onerror: ((event: Event) => void) | null = null;

	send(data: string | Uint8Array) {
		this.sent.push(data);
	}
	close(code = 1000) {
		this.closedWith = code;
		this.readyState = 3;
	}
	open() {
		this.readyState = 1;
		this.onopen?.(new Event('open'));
	}
	text(frame: object) {
		this.onmessage?.({ data: JSON.stringify(frame) } as MessageEvent);
	}
	drop(code = 1006) {
		this.readyState = 3;
		this.onclose?.({ code } as CloseEvent);
	}
}

function relay() {
	const sockets: FakeSocket[] = [];
	const events: string[] = [];
	const path = new RelaySocket({
		url: 'wss://caissa.test/relay/abcdefgh',
		connect: () => {
			const s = new FakeSocket();
			sockets.push(s);
			return s;
		},
		backoffMs: 100,
		maxBackoffMs: 1000,
		silenceMs: 5000,
		fullRetryMs: 5000,
		random: () => 1
	});
	path.listen({
		open: () => events.push('open'),
		close: () => events.push('close'),
		frame: (f) => events.push(`frame ${f.join()}`),
		peer: (present) => events.push(present ? 'peer' : 'no peer'),
		failed: (failure) => events.push(`failed ${failure}`)
	});
	return { path, sockets, events, last: () => sockets.at(-1)! };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('relay socket', () => {
	it('reports presence, passes binary frames up and answers pings', () => {
		const { path, events, last } = relay();
		last().open();
		last().text({ t: 'peers', n: 1 });
		last().text({ t: 'join' });
		last().onmessage?.({ data: new Uint8Array([1, 2]).buffer } as MessageEvent);
		last().text({ t: 'ping' });
		last().text({ t: 'leave' });
		expect(events).toEqual(['open', 'peer', 'frame 1,2', 'no peer']);
		expect(last().sent).toEqual(['{"t":"pong"}']);
		path.send(new Uint8Array([3]));
		expect(last().sent.at(-1)).toEqual(new Uint8Array([3]));
	});

	it('reconnects with a doubling backoff that resets once a socket opens', () => {
		const { sockets, events, last } = relay();
		last().drop();
		vi.advanceTimersByTime(99);
		expect(sockets).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(sockets).toHaveLength(2);
		last().drop();
		vi.advanceTimersByTime(199);
		expect(sockets).toHaveLength(2);
		vi.advanceTimersByTime(1);
		expect(sockets).toHaveLength(3);
		last().open();
		last().drop();
		vi.advanceTimersByTime(100);
		expect(sockets).toHaveLength(4);
		expect(events.filter((e) => e === 'open')).toHaveLength(1);
	});

	it('gives up on a socket that has gone silent and dials again', () => {
		const { sockets, events, last } = relay();
		last().open();
		last().text({ t: 'peers', n: 2 });
		vi.advanceTimersByTime(5000);
		expect(sockets[0]!.closedWith).toBe(4000);
		expect(events).toEqual(['open', 'peer', 'no peer', 'close']);
		vi.advanceTimersByTime(100);
		expect(sockets).toHaveLength(2);
	});

	it('tries a full room again for a while, then stops for good', () => {
		const { path, sockets, events, last } = relay();
		last().open();
		last().drop(RELAY_CLOSE.roomFull);
		vi.advanceTimersByTime(100);
		expect(sockets).toHaveLength(2);
		for (let i = 0; i < 20 && !path.failure; i++) {
			last().drop(RELAY_CLOSE.roomFull);
			vi.advanceTimersByTime(1000);
		}
		expect(path.failure).toBe('room-full');
		expect(events.at(-1)).toBe('failed room-full');
		const tried = sockets.length;
		vi.advanceTimersByTime(10_000);
		expect(sockets).toHaveLength(tried);
	});

	it('gets into a room whose old socket the relay has let go', () => {
		const { path, sockets, events, last } = relay();
		last().drop(RELAY_CLOSE.roomFull);
		vi.advanceTimersByTime(100);
		last().open();
		last().text({ t: 'peers', n: 2 });
		expect(sockets).toHaveLength(2);
		expect(path.failure).toBeNull();
		expect(events).toEqual(['close', 'open', 'peer']);
	});

	it('waits out a busy relay', () => {
		const { path, sockets, last } = relay();
		for (let i = 0; i < 20; i++) {
			last().drop(RELAY_CLOSE.busy);
			vi.advanceTimersByTime(1000);
		}
		expect(sockets).toHaveLength(21);
		expect(path.failure).toBeNull();
	});

	it('closes without dialling again', () => {
		const { path, sockets, last } = relay();
		last().open();
		path.close();
		vi.advanceTimersByTime(10_000);
		expect(sockets).toHaveLength(1);
		expect(path.isOpen).toBe(false);
	});
});
