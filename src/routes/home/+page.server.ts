import { fail, redirect } from '@sveltejs/kit';
import { userClientFromToken } from '#lib/cookie';
import { getSupabaseService, type OrgMember, authEmail } from '#lib/db/supabase';
import { changeOwnPassword } from '#lib/actions/users';

type Flash = { kind: 'ok' | 'error'; message: string };

export async function load({ locals }: { locals: { token?: string } }) {
	if (!locals.token) redirect(302, '/login');

	// The user's own JWT (from the cookie) so RLS limits the membership
	// rows to their own. An org's admin rows are readable by every member,
	// so the active check must look at the caller's own row.
	const userClient = userClientFromToken(locals.token!);
	const { data: meUser } = await userClient.auth.getUser();
	const myUserId = meUser.user?.id;
	const { data: rows } = myUserId
		? await userClient.from('org_members').select('*').eq('user_id', myUserId)
		: { data: undefined };
	const me = (rows?.[0] as OrgMember | undefined) ?? null;
	if (!me) redirect(302, '/login');
	if (!me.active) redirect(302, '/login?deactivated=1');

	// Org read goes through the service client so a deactivated admin's
	// org row is still readable while they see the deactivated notice.
	const service = getSupabaseService();
	const { data: org } = await service.from('orgs').select('*').eq('id', me.org_id).maybeSingle();
	if (!org) redirect(302, '/login');

	return { org, me };
}

export const actions = {
	changePassword: async ({ request, locals, cookies }) => {
		if (!locals.token) redirect(302, '/login');
		const userClient = userClientFromToken(locals.token!);
		const { data: meUser } = await userClient.auth.getUser();
		const username = String(meUser.user?.user_metadata?.username ?? '');
		const code = String(meUser.user?.user_metadata?.agency_code ?? '');
		const form = await request.formData();
		const result = await changeOwnPassword(userClient, {
			currentPassword: String(form.get('currentPassword') ?? ''),
			newPassword: String(form.get('newPassword') ?? ''),
			confirm: String(form.get('confirm') ?? ''),
			email: authEmail(username, code)
		});
		if (!result.ok) {
			return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		}
		// Supabase invalidates the old JWT when the password changes, so
		// refresh the cookie with the fresh access token before re-rendering.
		if (result.accessToken) {
			cookies.set('sb-access-token', result.accessToken, {
				path: '/',
				httpOnly: true,
				sameSite: 'lax',
				maxAge: result.accessExpiresIn ?? 3600
			});
			// The hook read the old token at request start; update it so
			// load() in this same request uses the fresh one.
			(locals as { token?: string }).token = result.accessToken;
		}
		return { flash: { kind: 'ok', message: result.message ?? 'Password changed.' } as Flash };
	}
};
