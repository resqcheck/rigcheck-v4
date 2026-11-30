import { fail, redirect } from '@sveltejs/kit';
import { userClientFromToken } from '#lib/cookie';
import { getSupabaseService, type OrgMember, type Org } from '#lib/db/supabase';
import { addItem, updateItem, deleteItem } from '#lib/actions/items';

type Flash = { kind: 'ok' | 'error'; message: string };

export interface ItemRow {
	id: string;
	org_id: string;
	name: string;
	category: string | null;
	unit: string | null;
	tracks_lot: boolean;
	tracks_expiration: boolean;
	serialized: boolean;
	serial_number: string | null;
	assigned_name: string | null;
	created_at: string;
}

// The items page is admin-only end to end: non-admin members are
// redirected to /home before anything is loaded.
async function currentAdmin(ctx: { locals: { token?: string } }) {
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
	if (me.role !== 'admin' || !me.active) redirect(302, '/home');

	const service = getSupabaseService();
	const { data: org } = await service.from('orgs').select('*').eq('id', me.org_id).maybeSingle();
	return { me, org: (org as Org | null) };
}

export async function load({ locals }: { locals: { token?: string } }) {
	const { me, org } = await currentAdmin({ locals });
	const service = getSupabaseService();
	// RLS: items_member_read limits the catalog to this org.
	const { data: items, error: itemsErr } = await service
		.from('items')
		.select('*')
		.eq('org_id', me.org_id)
		.order('name');
	if (itemsErr) console.warn('items read failed:', itemsErr.message);
	return { me, org, items: (items ?? []) as ItemRow[] };
}

export const actions = {
	add: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await addItem(service, {
			orgId: me.org_id,
			name: String(form.get('name') ?? ''),
			category: String(form.get('category') ?? ''),
			unit: String(form.get('unit') ?? ''),
			tracksLot: form.get('tracksLot') !== null,
			tracksExpiration: form.get('tracksExpiration') !== null,
			serialized: form.get('serialized') !== null,
			serialNumber: String(form.get('serialNumber') ?? ''),
			assignedName: String(form.get('assignedName') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/items');
	},

	updateSettings: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await updateItem(service, {
			orgId: me.org_id,
			itemId: String(form.get('itemId') ?? ''),
			tracksLot: form.get('tracksLot') !== null,
			tracksExpiration: form.get('tracksExpiration') !== null,
			serialized: form.get('serialized') !== null,
			serialNumber: String(form.get('serialNumber') ?? ''),
			assignedName: String(form.get('assignedName') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/items');
	},

	delete: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await deleteItem(service, {
			orgId: me.org_id,
			itemId: String(form.get('itemId') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/items');
	}
};
