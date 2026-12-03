/**
 * Keeps caissa working offline on any static host.
 *
 * Each build precaches itself, static files included (the engine and the piece sets), under
 * its own cache, and every navigation gets the cached app shell. Two sets of files are the
 * exception. Maia, the model the human-like bots play with: the model, the worker that runs it
 * and onnxruntime's WebAssembly, about 13 MB compressed that only a game against one of them
 * needs. And the puzzle shards, 2.4 MB of which a player near one rating needs one or two. They
 * are fetched on first use into a cache of their own that outlives builds; a new build drops
 * from it whatever it no longer ships, as a shard whose contents, and so name, changed.
 *
 * A new build installs in the background and waits: it takes over at the next launch, once no
 * window runs the old build, or sooner when a page posts `skip-waiting`. Taking over at once
 * would pull the old build's cache from under an open tab, whose next lazily loaded chunk would
 * then fail, possibly in the middle of a game.
 */
import { dev, version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';
import { CACHE_PREFIX, LAZY_CACHE } from '#lib/shell/caches.ts';

const CACHE = `${CACHE_PREFIX}${version}`;
const SHELL = '/';
/** Maia's model, the web worker the build emits for it with the runtime's files, and the puzzles. */
const LAZY = ['/maia/', '/_app/immutable/workers/', '/lichess-puzzles/'];
const lazy = (path: string) => LAZY.some((prefix) => path.startsWith(prefix));
const FILES = [...immutable.map((f) => `/${f.path}`), ...assets.map((f) => `/${f.path}`)];
const PRECACHE = [SHELL, ...FILES.filter((path) => !lazy(path))];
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
	const kept = await caches.open(LAZY_CACHE);
	for (const request of await kept.keys())
		if (!FILES.includes(new URL(request.url).pathname)) await kept.delete(request);
	const older = (await caches.keys()).filter(
		(k) => k.startsWith(CACHE_PREFIX) && k !== CACHE && k !== LAZY_CACHE
	);
	await Promise.all(older.map((k) => caches.delete(k)));
	if (older.length > 0) return;

	await self.clients.claim();
}

self.addEventListener('message', (event) => {
	if (event.data === 'skip-waiting') void self.skipWaiting();
	// A page asks a build waiting to take over which version it is, to offer it by name.
	if (event.data === 'version') event.source?.postMessage({ version: __CAISSA_VERSION__ });
});

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (dev || request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin || url.pathname.startsWith('/sync/')) return;
	event.respondWith(serve(request.mode === 'navigate' ? SHELL : url.pathname, request));
});

async function serve(key: string, request: Request): Promise<Response> {
	const cache = await caches.open(lazy(key) ? LAZY_CACHE : CACHE);
	const cached = await cache.match(key);
	if (cached) return cached;
	const response = await fetch(request);
	if (response.ok && (lazy(key) || KEEP.some((prefix) => key.startsWith(prefix)))) {
		await cache.put(key, response.clone());
	}
	return response;
}
