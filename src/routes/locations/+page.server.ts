import { fail, redirect } from '@sveltejs/kit';
import { userClientFromToken } from '#lib/cookie';
import { getSupabaseService, type OrgMember, type Org } from '#lib/db/supabase';
import { addLocation, renameLocation, setLocationParent, deleteLocation, cloneLocation } from '#lib/actions/locations';
import { LOCATION_TYPES, type LocationType } from '#lib/auth-helpers';
import type { LocationRow } from '#lib/locations';

type Flash = { kind: 'ok' | 'error'; message: string };

// Server-side gate: every action verifies the caller is an active
// admin of the org before touching any location. The acting user id
// is passed to the RPCs as p_caller so the database admin gate still
// enforces admin-only. The UI hiding of the edit controls is just
// convenience; this is the real enforcement.
async function currentAdmin(ctx: { locals: { token?: string } }) {
	const token = ctx.locals.token;
	if (!token) redirect(302, '/login');
	const userClient = userClientFromToken(token!);
	// The user's own membership row. An org's admin rows are readable
	// by every member (RLS read policy), so the role check must look
	// at the caller's own row, not an arbitrary row from the org.
	const { data: meUser } = await userClient.auth.getUser();
	const myUserId = meUser.user?.id;
	const { data: rows, error: rowsErr } = myUserId
		? await userClient.from('org_members').select('*').eq('user_id', myUserId)
		: { data: undefined };
	if (rowsErr) console.warn('org_members member read failed:', rowsErr.message);
	const me = (rows?.[0] as OrgMember | undefined) ?? null;
	if (!me) redirect(302, '/login');
	if (me.role !== 'admin' || !me.active) redirect(302, '/home');

	const service = getSupabaseService();
	const { data: org } = await service.from('orgs').select('*').eq('id', me.org_id).maybeSingle();
	return { me, org: org as Org | null };
}

// Read gate: every active member of the org can read the tree, so
// this load() does not require the admin role.
async function currentMember(ctx: { locals: { token?: string } }) {
	const token = ctx.locals.token;
	if (!token) redirect(302, '/login');
	const userClient = userClientFromToken(token!);
	const { data: meUser } = await userClient.auth.getUser();
	const myUserId = meUser.user?.id;
	const { data: rows } = myUserId
		? await userClient.from('org_members').select('*').eq('user_id', myUserId)
		: { data: undefined };
	const me = (rows?.[0] as OrgMember | undefined) ?? null;
	if (!me) redirect(302, '/login');
	if (!me.active) redirect(302, '/login?deactivated=1');

	const service = getSupabaseService();
	const { data: org } = await service.from('orgs').select('*').eq('id', me.org_id).maybeSingle();
	// RLS: the user's own JWT limits this to their org's rows.
	const locRes = await userClient
		.from('locations')
		.select('*')
		.eq('org_id', me.org_id)
		.order('sort_order');
	if (locRes.error) console.warn('locations read failed:', locRes.error.message);
	return {
		me,
		org: (org as Org | null),
		locations: (locRes.data ?? []) as LocationRow[]
	};
}

export async function load({ locals }: { locals: { token?: string } }) {
	const { me, org, locations } = await currentMember({ locals });
	return { me, org, locations, isAdmin: me.role === 'admin' && me.active };
}

export const actions = {
	add: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const parentId = String(form.get('parentId') ?? '') || null;
		const result = await addLocation(service, {
			orgId: me.org_id,
			name: String(form.get('name') ?? ''),
			type: String(form.get('type') ?? ''),
			parentId,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/locations');
	},

	rename: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await renameLocation(service, {
			orgId: me.org_id,
			locationId: String(form.get('locationId') ?? ''),
			newName: String(form.get('newName') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/locations');
	},

	move: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const newParentId = String(form.get('newParentId') ?? '') || null;
		const result = await setLocationParent(service, {
			orgId: me.org_id,
			locationId: String(form.get('locationId') ?? ''),
			newParentId,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/locations');
	},

	clone: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const newParentId = String(form.get('newParentId') ?? '') || null;
		const result = await cloneLocation(service, {
			orgId: me.org_id,
			locationId: String(form.get('locationId') ?? ''),
			newName: String(form.get('newName') ?? ''),
			newParentId,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/locations');
	},

	delete: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await deleteLocation(service, {
			orgId: me.org_id,
			locationId: String(form.get('locationId') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/locations');
	}
};
