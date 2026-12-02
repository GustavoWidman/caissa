/**
 * Keeps caissa working offline on any static host.
 *
 * Each build precaches itself, static files included (the engine and the piece sets), under
 * its own cache, and every navigation gets the cached app shell. Maia, the model the human-like
 * bots play with, is the exception: about 13 MB that only a game against one of them needs, so
 * it is fetched on first use into a cache of its own that outlives builds. A new build installs in the
 * background and waits: it takes over at the next launch, once no window runs the old build,
 * or sooner when a page posts `skip-waiting`. Taking over at once would pull the old build's
 * cache from under an open tab, whose next lazily loaded chunk would then fail, possibly in
 * the middle of a game.
 */
import { dev, version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';

const PREFIX = 'caissa-';
const CACHE = `${PREFIX}${version}`;
const SHELL = '/';
const LAZY = '/maia/';
/** Rename it whenever a file under /maia/ changes: the model or onnxruntime's version. */
const LAZY_CACHE = `${PREFIX}maia-3-5m-ort-1.23.2`;
const PRECACHE = [
	SHELL,
	...immutable.map((f) => `/${f.path}`),
	...assets.map((f) => `/${f.path}`).filter((path) => !path.startsWith(LAZY))
];
const KEEP = ['/engine/', '/pieces/'];

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(PRECACHE.map((path) => new Request(path, { cache: 'reload' }))))
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(activate());
});

async function activate() {
	const older = (await caches.keys()).filter(
		(k) => k.startsWith(PREFIX) && k !== CACHE && k !== LAZY_CACHE
	);
	await Promise.all(older.map((k) => caches.delete(k)));
	if (older.length > 0) return;

	await self.clients.claim();
}

self.addEventListener('message', (event) => {
	if (event.data === 'skip-waiting') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (dev || request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	event.respondWith(serve(request.mode === 'navigate' ? SHELL : url.pathname, request));
});

async function serve(key: string, request: Request): Promise<Response> {
	const cache = await caches.open(key.startsWith(LAZY) ? LAZY_CACHE : CACHE);
	const cached = await cache.match(key);
	if (cached) return cached;
	const response = await fetch(request);
	if (response.ok && [...KEEP, LAZY].some((prefix) => key.startsWith(prefix))) {
		await cache.put(key, response.clone());
	}
	return response;
}
