import { defineEnvVars } from '@sveltejs/kit/env';

// PUBLIC_* vars are inlined into the browser bundle; everything else is
// server-only and read from process.env at start.
export const variables = defineEnvVars({
	PUBLIC_SUPABASE_URL: { public: true },
	PUBLIC_SUPABASE_ANON_KEY: { public: true },
	SUPABASE_SERVICE_ROLE_KEY: {},
	SUPABASE_DB_URL: {}
});
