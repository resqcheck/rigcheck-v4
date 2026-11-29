import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from '$app/env/public';

export type OrgRole = 'admin' | 'supervisor' | 'crew';

export interface Org {
	id: string;
	name: string;
	code: string;
}

export interface OrgMember {
	org_id: string;
	user_id: string;
	username: string;
	display_name: string;
	role: OrgRole;
	active: boolean;
}

export type Result =
	| { ok: true; message?: string }
	| { ok: false; error: string };

let browserClient: SupabaseClient | undefined;

export function getSupabaseBrowser(): SupabaseClient {
	if (!browserClient) {
		browserClient = createClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, {
			auth: { persistSession: true, autoRefreshToken: true, flowType: 'implicit' }
		});
	}
	return browserClient;
}

export function getSupabaseService(): SupabaseClient {
	const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
	return createClient(PUBLIC_SUPABASE_URL, key, { auth: { persistSession: false } });
}

export function authEmail(username: string, agencyCode: string): string {
	return `${username.toLowerCase()}@${agencyCode.toLowerCase()}.rigcheck.local`;
}
