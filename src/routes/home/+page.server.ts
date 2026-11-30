import { redirect } from '@sveltejs/kit';
import { userClientFromToken } from '#lib/cookie';
import { getSupabaseService, type OrgMember } from '#lib/db/supabase';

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
