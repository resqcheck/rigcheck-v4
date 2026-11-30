import { error } from '@sveltejs/kit';
import { userClientFromToken } from '#lib/cookie';
import type { OrgMember } from '#lib/db/supabase';

export async function GET(event) {
	const { request, params, locals } = event;
	const token = locals.token;
	if (!token) return new Response('not_authenticated', { status: 401 });
	const userClient = userClientFromToken(token);
	const { data: meUser } = await userClient.auth.getUser();
	const myUserId = meUser.user?.id;
	const { data: rows } = myUserId
		? await userClient.from('org_members').select('*').eq('user_id', myUserId)
		: { data: undefined };
	const me = (rows?.[0] as OrgMember | undefined) ?? null;
	if (!me || !me.active) return new Response('not_authenticated', { status: 401 });

	// RLS: the user's own JWT limits stock_movements to their org;
	// a cross-org stock id simply returns zero rows.
	const { data: movements } = await userClient
		.from('stock_movements')
		.select('*')
		.eq('stock_id', params.stockId)
		.order('created_at', { ascending: false });

	return Response.json({ data: movements ?? [] });
}
