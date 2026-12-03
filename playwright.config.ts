import { defineConfig, devices } from '@playwright/test';
import { RELAY_CMD, relayArgs } from './relay/harness.ts';

const PORT = Number(process.env.PORT ?? 4173);
/** The relay for games against a friend, which the preview server proxies `/relay/*` to. */
const RELAY_PORT = Number(process.env.RELAY_PORT ?? PORT + 2000);

export default defineConfig({
	testDir: 'tests',
	testMatch: '*.e2e.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	webServer: [
		{
			command: [
				...RELAY_CMD,
				...relayArgs(RELAY_PORT, { origins: [`http://localhost:${PORT}`] })
			].join(' '),
			url: `http://127.0.0.1:${RELAY_PORT}/relay/health`,
			reuseExistingServer: process.env.E2E_REUSE === '1'
		},
		{
			command: `bun run build && bunx vite preview --port ${PORT} --strictPort`,
			port: PORT,
			env: { RELAY_PORT: String(RELAY_PORT) },
			reuseExistingServer: process.env.E2E_REUSE === '1',
			timeout: 180_000
		}
	],
	use: { baseURL: `http://localhost:${PORT}` },
	projects: [
		{
			name: 'phone',
			use: { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }
		},
		{
			name: 'desktop',
			use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }
		}
	]
});
