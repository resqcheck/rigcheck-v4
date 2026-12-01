import { fail, redirect } from '@sveltejs/kit';
import { userClientFromToken } from '#lib/cookie';
import { getSupabaseService, type OrgMember, type Org } from '#lib/db/supabase';
import { addStock, moveStock, removeStock, STOCK_REMOVE_REASONS } from '#lib/actions/stock';
import { addPlaceholder, deletePlaceholder, addSlot, updateSlot, setSlotItem, deleteSlot } from '#lib/actions/placeholders';
import { buildLocationTree, type LocationRow } from '#lib/locations';

type Flash = { kind: 'ok' | 'error'; message: string };

// Slice 05: seal status read on the inventory page.
export interface SealStatusRow {
	location_id: string;
	org_id: string;
	sealable: boolean;
	needs_restock: boolean;
	status: 'sealed' | 'broken' | 'never_sealed';
	seal_number: string | null;
	sealed_by: string | null;
	sealed_at: string | null;
	broken_at: string | null;
	break_reason: string | null;
}

// One inventory row: a stock row joined to its item and the full
// location path, with days-until-expiration computed at read time
// by the view (never stored).
export interface InventoryRow {
	stock_id: string;
	org_id: string;
	item_id: string;
	item_name: string;
	category: string | null;
	unit: string | null;
	serialized: boolean;
	serial_number: string | null;
	assigned_name: string | null;
	location_id: string;
	location_name: string;
	location_path: string;
	manufacturer: string | null;
	distributor: string | null;
	lot: string | null;
	expiration: string | null;
	quantity: number;
	days_until_expiration: number | null;
}

export interface MovementRow {
	id: string;
	stock_id: string | null;
	item_id: string;
	location_id: string;
	type: string;
	quantity: number;
	reason: string | null;
	lot: string | null;
	expiration: string | null;
	manufacturer: string | null;
	created_at: string;
	actor_id: string | null;
}

export interface PlaceholderRow {
	id: string;
	org_id: string;
	location_id: string;
	item_id: string;
	expected_quantity: number;
}

export interface SlotRow {
	id: string;
	org_id: string;
	location_id: string;
	expected_quantity: number;
	current_item: string | null;
}

export interface SlotAllowedItem {
	slot_id: string;
	item_id: string;
}

// Read gate: every active member of the org can read the
// inventory (same as locations); the write actions below are
// admin-gated.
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
	const locRes = await userClient.from('locations').select('*').eq('org_id', me.org_id).order('sort_order');
	if (locRes.error) console.warn('locations read failed:', locRes.error.message);
	const viewRes = await userClient.from('inventory_view').select('*').eq('org_id', me.org_id);
	if (viewRes.error) console.warn('inventory read failed:', viewRes.error.message);
	const itemsRes = await userClient.from('items').select('*').eq('org_id', me.org_id).order('name');
	if (itemsRes.error) console.warn('items read failed:', itemsRes.error.message);
	// Placeholders + slots (slice 04): RLS reads as the member.
	const phRes = await userClient.from('location_placeholders').select('*').eq('org_id', me.org_id);
	if (phRes.error) console.warn('placeholders read failed:', phRes.error.message);
	const slotRes = await userClient.from('location_slots').select('*').eq('org_id', me.org_id);
	if (slotRes.error) console.warn('slots read failed:', slotRes.error.message);
	const allowedRes = await userClient.from('slot_allowed_items').select('*');
	if (allowedRes.error) console.warn('slot allowed items read failed:', allowedRes.error.message);
	// Slice 05: seal status for the locations page.
	const sealRes = await userClient.from('seal_status_view').select('*').eq('org_id', me.org_id);
	if (sealRes.error) console.warn('seal_status_view read failed:', sealRes.error.message);
	return {
		me,
		org: (org as Org | null),
		locations: (locRes.data ?? []) as LocationRow[],
		inventory: (viewRes.data ?? []) as InventoryRow[],
		items: (itemsRes.data ?? []) as { id: string; name: string }[],
		placeholders: (phRes.data ?? []) as PlaceholderRow[],
		slots: (slotRes.data ?? []) as SlotRow[],
		slotAllowedItems: (allowedRes.data ?? []) as SlotAllowedItem[],
		sealStatus: (sealRes.data ?? []) as SealStatusRow[],
		removeReasons: STOCK_REMOVE_REASONS
	};
}

// The write actions are admin-only: non-admin members are
// redirected to /home before any stock RPC is reached.
async function currentAdmin(ctx: { locals: { token?: string } }) {
	const { me } = await currentMember({ locals: ctx.locals });
	if (me.role !== 'admin' || !me.active) redirect(302, '/home');
	return { me };
}

export async function load({ locals }: { locals: { token?: string } }) {
	const { me, org, locations, inventory, items, placeholders, slots, slotAllowedItems, sealStatus, removeReasons } =
		await currentMember({ locals });
	return {
		me,
		org,
		locations,
		inventory,
		items,
		placeholders,
		slots,
		slotAllowedItems,
		sealStatus,
		isAdmin: me.role === 'admin' && me.active,
		removeReasons
	};
}

export const actions = {
	add: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await addStock(service, {
			orgId: me.org_id,
			itemId: String(form.get('itemId') ?? ''),
			locationId: String(form.get('locationId') ?? ''),
			manufacturer: String(form.get('manufacturer') ?? ''),
			distributor: String(form.get('distributor') ?? ''),
			lot: String(form.get('lot') ?? ''),
			expiration: String(form.get('expiration') ?? ''),
			quantity: Number(form.get('quantity') ?? 0),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/inventory');
	},

	move: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await moveStock(service, {
			orgId: me.org_id,
			itemId: String(form.get('itemId') ?? ''),
			fromLocationId: String(form.get('fromLocationId') ?? ''),
			toLocationId: String(form.get('toLocationId') ?? ''),
			quantity: Number(form.get('quantity') ?? 0),
			lot: String(form.get('lot') ?? ''),
			expiration: String(form.get('expiration') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/inventory');
	},

	remove: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await removeStock(service, {
			orgId: me.org_id,
			itemId: String(form.get('itemId') ?? ''),
			locationId: String(form.get('locationId') ?? ''),
			quantity: Number(form.get('quantity') ?? 0),
			reason: String(form.get('reason') ?? ''),
			lot: String(form.get('lot') ?? ''),
			expiration: String(form.get('expiration') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/inventory');
	},

	// ---- slice 04: placeholder + slot admin actions ----
	addPlaceholder: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await addPlaceholder(service, {
			orgId: me.org_id,
			locationId: String(form.get('locationId') ?? ''),
			itemId: String(form.get('itemId') ?? ''),
			quantity: Number(form.get('quantity') ?? 0),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/inventory');
	},

	deletePlaceholder: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await deletePlaceholder(service, {
			orgId: me.org_id,
			placeholderId: String(form.get('placeholderId') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/inventory');
	},

	addSlot: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const allowedItemIds = form.getAll('allowedItemIds').map(String).filter((s) => s);
		const result = await addSlot(service, {
			orgId: me.org_id,
			locationId: String(form.get('locationId') ?? ''),
			quantity: Number(form.get('quantity') ?? 0),
			allowedItemIds,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/inventory');
	},

	setSlotItem: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const currentItem = String(form.get('currentItem') ?? '') || null;
		const result = await setSlotItem(service, {
			orgId: me.org_id,
			slotId: String(form.get('slotId') ?? ''),
			currentItem,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/inventory');
	},

	deleteSlot: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await deleteSlot(service, {
			orgId: me.org_id,
			slotId: String(form.get('slotId') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/inventory');
	}
};
