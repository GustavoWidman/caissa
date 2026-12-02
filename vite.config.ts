import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import pkg from './package.json' with { type: 'json' };

/** The relay for games against a friend, which pages reach at `/relay/*` on their own host. */
const relay = {
	'/relay': { target: `http://127.0.0.1:${process.env.RELAY_PORT ?? 8790}`, ws: true }
};

export default defineConfig({
	server: { proxy: relay },
	preview: { proxy: relay },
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
