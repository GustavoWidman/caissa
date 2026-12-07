/** The version of the build that runs. */
export const VERSION = __CAISSA_VERSION__;

/** How often an open app looks for a new build, and how soon again it looks when shown. */
const CHECK_EVERY_MS = 15 * 60_000;
const RECHECK_AFTER_MS = 60_000;

/**
 * A new build of caissa that the service worker has installed and that waits to take over. It
 * takes over by itself only once no window runs the old build, and a home screen app or a
 * browser tab can stay open for days, so the app offers a reload, and the next move between
 * screens loads in the new build. The app looks for a new build when it starts, whenever it comes
 * back into view, and every quarter of an hour while it stays open.
 */
class Update {
	/** The waiting build's version; null while none waits. */
	version = $state<string | null>(null);
	/** A build waits to take over. */
	ready = $state(false);

	#registration: ServiceWorkerRegistration | undefined;
	#checkedAt = 0;

	/** Starts looking for new builds. Returns a function that stops it. */
	watch(): () => void {
		const container = navigator.serviceWorker;
		if (!container) return () => undefined;
		const stop = new AbortController();
		const { signal } = stop;

		container.addEventListener(
			'message',
			({ data }) => {
				if (typeof data?.version === 'string') this.version = data.version;
			},
			{ signal }
		);

		void container.getRegistration().then((registration) => {
			if (!registration || signal.aborted) return;
			this.#registration = registration;
			this.#notice(registration);
			registration.addEventListener(
				'updatefound',
				() => {
					const installing = registration.installing;
					installing?.addEventListener('statechange', () => this.#notice(registration), {
						signal
					});
				},
				{ signal }
			);
			this.#check();
		});

		document.addEventListener(
			'visibilitychange',
			() => {
				if (!document.hidden && Date.now() - this.#checkedAt > RECHECK_AFTER_MS) this.#check();
			},
			{ signal }
		);
		const timer = setInterval(() => !document.hidden && this.#check(), CHECK_EVERY_MS);
		signal.addEventListener('abort', () => clearInterval(timer));
		return () => stop.abort();
	}

	/**
	 * Lets the waiting build take over, then loads `href` in it, or this page again. `replace`
	 * loads `href` in place of the entry on show in the history.
	 */
	reload(href?: string, { replace = false } = {}): void {
		const load = () =>
			href ? (replace ? location.replace(href) : location.assign(href)) : location.reload();
		const waiting = this.#registration?.waiting;
		if (!waiting) return load();
		navigator.serviceWorker.addEventListener('controllerchange', load, { once: true });
		waiting.postMessage('skip-waiting');
	}

	#check() {
		this.#checkedAt = Date.now();
		void this.#registration?.update().catch(() => undefined);
	}

	/** Marks a waiting build ready, unless it is the first one, which no page runs yet. */
	#notice(registration: ServiceWorkerRegistration) {
		const waiting = registration.waiting;
		if (!waiting || !navigator.serviceWorker.controller) return;
		this.ready = true;
		waiting.postMessage('version');
	}
}

export const update = new Update();
