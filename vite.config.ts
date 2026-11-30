import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import fs from 'node:fs';
import path from 'node:path';

// Load .env into process.env for the dev server and tests, so server-only
// keys (SUPABASE_SERVICE_ROLE_KEY, SUPABASE_DB_URL) are available to the
// SvelteKit server. PUBLIC_* values are also inlined into the browser
// bundle by SvelteKit from the same file.
function loadDotEnv() {
	const envPath = path.resolve(process.cwd(), '.env');
	if (!fs.existsSync(envPath)) return;
	const lines = fs.readFileSync(envPath, 'utf8').split('\n');
	for (const line of lines) {
		const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
		if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
	}
}
loadDotEnv();

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			preprocess: vitePreprocess(),
			compilerOptions: {
				// Force runes mode for the project, except for libraries.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Local dev/preview: adapter-node. For a deployment target, swap
			// the adapter (e.g. adapter-auto for the host's platform).
			adapter: adapter(),
			// Form posts arrive via Caddy (HTTPS) at preview.lab.fordt.dev.
			csrf: { trustedOrigins: ['https://preview.lab.fordt.dev'] }
		})
	],
	preview: { allowedHosts: ['preview.lab.fordt.dev'] },
	server: { allowedHosts: ['preview.lab.fordt.dev'] },
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
