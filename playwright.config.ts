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
	timeout: 90_000,
	fullyParallel: false,
	workers: 1,
	reporter: 'list',
	use: {
		baseURL: 'http://127.0.0.1:4321',
		...devices['Desktop Chrome']
	},
	webServer: [
		{
			// --bypass-lock: vite refuses to start when a previous dev process
			// left a lock for the same project; we reuse existing servers.
			command: 'npm run dev -- --port 4321 --host 127.0.0.1 --bypass-lock',
			url: 'http://127.0.0.1:4321',
			timeout: 180_000,
			run: 'on-failure',
			reuseExistingServer: true
		}
	]
});
