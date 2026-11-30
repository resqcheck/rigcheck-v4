import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

// Load .env into process.env so test processes can reach the Supabase
// service key and URL. Never print the values.
function loadDotEnv() {
	const envPath = process.env.TEST_ENV_PATH ?? process.cwd() + '/.env';
	if (!fs.existsSync(envPath)) return;
	const lines = fs.readFileSync(envPath, 'utf8').split('\n');
	for (const line of lines) {
		const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
		if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
	}
}
loadDotEnv();

// Playwright must run on its own port (never 4321 or 4173). Override with TEST_BASE_PORT.
const TEST_BASE_PORT = process.env.TEST_BASE_PORT ?? '4321';

export default defineConfig({
	testDir: './tests',
	testMatch: /.*\.e2e\.ts/,
	timeout: 30_000,
	fullyParallel: false,
	workers: 1,
	retries: 0,
	reporter: 'line',
	use: {
		baseURL: 'http://127.0.0.1:' + TEST_BASE_PORT,
		trace: 'retain-on-failure',
		...devices['Desktop Chrome']
	},
	webServer: {
		// Fresh production build + preview every run: no stale dev servers,
		// no on-demand compiling eating into test timeouts.
		command: `npm run build && npm run preview -- --port ${TEST_BASE_PORT} --strictPort --host 127.0.0.1 --bypass-lock`,
		url: 'http://127.0.0.1:' + TEST_BASE_PORT,
		timeout: 180_000,
		reuseExistingServer: true,
		stdout: 'ignore',
		stderr: 'pipe'
	}
});
