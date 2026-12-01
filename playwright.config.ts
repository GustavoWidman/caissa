import { defineConfig, devices } from '@playwright/test';

// A fresh build per run by default: a reused server may be another checkout's build.
const PORT = Number(process.env.PORT ?? 4173);

export default defineConfig({
	testDir: 'tests',
	testMatch: '*.e2e.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	webServer: {
		command: `bun run build && bunx vite preview --port ${PORT} --strictPort`,
		port: PORT,
		reuseExistingServer: process.env.E2E_REUSE === '1',
		timeout: 180_000
	},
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
