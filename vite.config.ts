import { defineConfig } from 'vitest/config';
import type { Connect, Plugin } from 'vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import pkg from './package.json' with { type: 'json' };

// Cross-origin isolation lets the multi-threaded engine use SharedArrayBuffer.
const isolation = {
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Cross-Origin-Embedder-Policy': 'require-corp'
};

// SvelteKit's preview middleware answers before Vite applies `preview.headers`, so a
// middleware registered ahead of SvelteKit's sets the headers on every response.
function crossOriginIsolation(): Plugin {
	const setHeaders: Connect.NextHandleFunction = (_req, res, next) => {
		for (const [name, value] of Object.entries(isolation)) res.setHeader(name, value);
		next();
	};
	return {
		name: 'caissa:cross-origin-isolation',
		configureServer: (server) => void server.middlewares.use(setHeaders),
		configurePreviewServer: (server) => void server.middlewares.use(setHeaders)
	};
}

export default defineConfig({
	define: { __CAISSA_VERSION__: JSON.stringify(pkg.version) },
	plugins: [
		crossOriginIsolation(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ fallback: 'index.html' })
		})
	],
	test: {
		expect: { requireAssertions: true },
		include: ['src/**/*.{test,spec}.{js,ts}'],
		environment: 'node'
	}
});
