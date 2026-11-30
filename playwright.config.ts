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

export default defineConfig({
	testDir: './tests',
	testMatch: /.*\.e2e\.ts/,
	timeout: 30_000,
	fullyParallel: false,
	workers: 1,
	retries: 0,
	reporter: 'line',
	use: {
		baseURL: 'http://127.0.0.1:4321',
		trace: 'retain-on-failure',
		...devices['Desktop Chrome']
	},
	webServer: {
		// Fresh production build + preview every run: no stale dev servers,
		// no on-demand compiling eating into test timeouts.
		command: 'npm run build && npm run preview -- --port 4321 --strictPort --host 127.0.0.1',
		url: 'http://127.0.0.1:4321',
		timeout: 180_000,
		reuseExistingServer: false,
		stdout: 'ignore',
		stderr: 'pipe'
	}
});
