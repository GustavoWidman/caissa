import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
	testDir: 'tests',
	testMatch: '*.e2e.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	webServer: {
		command: `bun run build && bunx vite preview --config tests/preview.config.ts --port ${PORT} --strictPort`,
		port: PORT,
		reuseExistingServer: !process.env.CI,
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
