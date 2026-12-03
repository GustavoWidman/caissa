import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import pkg from './package.json' with { type: 'json' };

/**
 * The server, which pages reach on their own host: the relay for games against a friend at
 * `/relay/*`, and sync at `/sync/v1/*`.
 */
const target = `http://127.0.0.1:${process.env.RELAY_PORT ?? 8790}`;
const server = {
	'/relay': { target, ws: true },
	'/sync/v1': { target }
};

export default defineConfig({
	server: { proxy: server },
	preview: { proxy: server },
	define: { __CAISSA_VERSION__: JSON.stringify(pkg.version) },
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ fallback: 'index.html' }),
			// The service worker answers every navigation with the cached root page, so its
			// asset URLs must resolve the same from any route.
			paths: { relative: false }
		})
	],
	test: {
		expect: { requireAssertions: true },
		include: ['src/**/*.{test,spec}.{js,ts}'],
		environment: 'node'
	}
});
