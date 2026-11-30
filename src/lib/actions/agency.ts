import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from '$app/env/public';
import { getSupabaseService, authEmail } from '#lib/db/supabase';
import { rpc } from '#lib/db/rpc';
import { AGENCY_CODE_RE, USERNAME_RE, PASSWORD_MIN } from '#lib/auth-helpers';

type FormState =
	| { state: 'signup'; errors?: string[] }
	| { state: 'success' };

// Sign up an agency: create the auth user via the Admin API (email
// confirmed at creation, no SMTP needed), then call create_agency_user
// (service_role only), which inserts the org + admin member in one
// transaction. If the RPC fails, delete the auth user.
export async function signUp(
	formData: FormData,
	setSessionCookie: (token: string) => void
): Promise<FormState> {
	const name = String(formData.get('name') ?? '').trim();
	const code = String(formData.get('code') ?? '').trim().toLowerCase();
	const username = String(formData.get('username') ?? '').trim().toLowerCase();
	const displayName = String(formData.get('displayName') ?? '').trim();
	const password = String(formData.get('password') ?? '');

	const errors: string[] = [];
	if (!name) errors.push('Agency name is required.');
	if (!AGENCY_CODE_RE.test(code)) errors.push('Agency code must be 2-12 lowercase letters/digits.');
	if (!USERNAME_RE.test(username)) errors.push('Username must start with a letter/digit and be 1-30 chars.');
	if (!displayName) errors.push('Display name is required.');
	if (password.length < PASSWORD_MIN) errors.push(`Password must be at least ${PASSWORD_MIN} characters.`);
	if (errors.length) return { state: 'signup', errors };

	const service = getSupabaseService();
	const email = authEmail(username, code);

	const created = await service.auth.admin.createUser({
		email,
		password,
		email_confirm: true,
		user_metadata: { username, agency_code: code, display_name: displayName }
	});
	if (created.error || !created.data.user) {
		return {
			state: 'signup',
			errors: [`Could not create user: ${created.error?.message ?? 'unknown'}`]
		};
	}
	const userId = created.data.user.id;

	const result = await rpc.createAgencyUser(service, {
		code,
		name,
		username,
		displayName,
		userId
	});

	if (!result.ok) {
		await service.auth.admin.deleteUser(userId);
		return {
			state: 'signup',
			errors: [
				result.error === 'agency_code_taken'
					? 'That agency code is already taken.'
					: `Could not create the agency (${result.error}).`
			]
		};
	}

	// Sign in server-side with the new credentials and set the session cookie.
	const { data, error } = await service.auth.signInWithPassword({ email, password });
	if (error || !data.session) {
		await service.auth.admin.deleteUser(userId);
		return { state: 'signup', errors: ['Signed up but could not start the session.'] };
	}
	setSessionCookie(data.session.access_token);
	return { state: 'success' };
}
