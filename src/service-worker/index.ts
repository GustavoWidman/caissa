/**
 * Keeps caissa working offline and cross-origin isolated on any static host.
 *
 * Each build precaches itself, static files included (the engine and the piece sets), under
 * its own cache, and every navigation gets the cached app shell. A new build installs in the
 * background and waits: it takes over at the next launch, once no window runs the old build,
 * or sooner when a page posts `skip-waiting`. Taking over at once would pull the old build's
 * cache from under an open tab, whose next lazily loaded chunk would then fail, possibly in
 * the middle of a game.
 *
 * Every response this worker serves carries COOP and COEP headers, so the page is cross-origin
 * isolated and the engine can run multi-threaded even when the host sends neither header.
 * The first page load happens before the worker exists, so once the first install activates,
 * it reloads open windows the host left unisolated.
 */
import { dev, version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';

const PREFIX = 'caissa-';
const CACHE = `${PREFIX}${version}`;
const SHELL = '/';
const PRECACHE = [SHELL, ...immutable.map((f) => `/${f.path}`), ...assets.map((f) => `/${f.path}`)];
/** Large static files kept on first use too, in case a build ships them outside the manifest. */
const KEEP = ['/engine/', '/pieces/'];

const ISOLATION = {
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Cross-Origin-Embedder-Policy': 'require-corp'
};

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
	const older = (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE);
	await Promise.all(older.map((k) => caches.delete(k)));
	if (older.length > 0) return;

	await self.clients.claim();
	const shell = await caches.match(SHELL, { cacheName: CACHE });
	if (shell?.headers.get('Cross-Origin-Embedder-Policy') === 'require-corp') return;
	// Not awaited: each reload needs this worker active, which waits for this function.
	for (const w of await self.clients.matchAll({ type: 'window' })) void w.navigate(w.url);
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
	const cache = await caches.open(CACHE);
	const cached = await cache.match(key);
	if (cached) return isolate(cached);
	const response = await fetch(request);
	if (response.ok && KEEP.some((prefix) => key.startsWith(prefix))) {
		await cache.put(key, response.clone());
	}
	return isolate(response);
}

function isolate(response: Response): Response {
	const headers = new Headers(response.headers);
	for (const [name, value] of Object.entries(ISOLATION)) headers.set(name, value);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}
