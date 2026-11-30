import { fail, redirect } from '@sveltejs/kit';
import { getSupabaseBrowser, getSupabaseService, authEmail } from '#lib/db/supabase';
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '$app/env/public';
import { createClient } from '@supabase/supabase-js';

type Result = { error?: string; deactivated?: boolean };

export const actions = {
	default: async ({ request, cookies }) => {
		const form = await request.formData();
		const agencyCode = String(form.get('agencyCode') ?? '').trim().toLowerCase();
		const username = String(form.get('username') ?? '').trim().toLowerCase();
		const password = String(form.get('password') ?? '');

		if (!agencyCode || !username || !password) {
			return fail(400, { error: 'All fields are required.' } as Result);
		}

		const email = authEmail(username, agencyCode);
		const service = getSupabaseService();
		const { data, error } = await service.auth.signInWithPassword({ email, password });
		if (error || !data.session) {
			// Go auth returns "User is banned" when the ban flag is set.
			const banned = /user (is )?banned/i.test(error?.message ?? '');
			return fail(
				400,
				{
					error: banned
						? 'This account is deactivated. Ask an agency admin to reactivate it.'
						: 'Sign in failed. Check the agency code, username and password.'
				} as Result
			);
		}

		// Sign-in succeeded at the auth layer. Now check membership: a
		// deactivated member is signed out again with an error.
		const userClient = createClient(
			PUBLIC_SUPABASE_URL,
			PUBLIC_SUPABASE_ANON_KEY,
			{
				auth: { persistSession: false },
				global: { headers: { Authorization: `Bearer ${data.session.access_token}` } }
			}
		);
		// The user's own membership row. An org's admin rows are readable by
		// every member (RLS read policy), so check the caller's own row, not
		// an arbitrary row from the org.
		const { data: meUser } = await userClient.auth.getUser();
		const myUserId = meUser.user?.id;
		const { data: rows } = myUserId
			? await userClient.from("org_members").select("*").eq("user_id", myUserId)
			: { data: [] as never[] };
		const me = rows?.[0];
		if (!me) {
			// No agency is attached to this auth user. Sign out and report
			// the mismatch instead of deleting the account.
			await service.auth.signOut();
			return fail(400, { error: 'No agency is attached to this account.' } as Result);
		}
		if (!me.active) {
			await service.auth.signOut();
			return fail(400, { error: 'This account is deactivated. Ask an agency admin to reactivate it.' } as Result);
		}

		cookies.set('sb-access-token', data.session.access_token, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: data.session.expires_in
		});
		redirect(303, '/home');
	}
};