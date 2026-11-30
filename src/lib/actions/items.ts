import type { SupabaseClient } from '@supabase/supabase-js';
import { rpc, type RpcResult } from '#lib/db/rpc';

export type ItemActionResult = { ok: true; message?: string } | { ok: false; error: string };

// Item catalog actions run under service_role (the only role that can
// write to the items table via the admin-gated RPCs). The acting
// admin's user id is passed as p_caller so the database admin gate
// still enforces admin-only; hiding the forms in the UI is just
// convenience, this is the server-side enforcement.

export async function addItem(
	service: SupabaseClient,
	args: {
		orgId: string;
		name: string;
		category: string;
		unit: string;
		tracksLot: boolean;
		tracksExpiration: boolean;
		serialized: boolean;
		serialNumber: string;
		assignedName: string;
		callerId: string;
	}
): Promise<ItemActionResult> {
	if (!args.name.trim()) return { ok: false, error: 'Item name is required.' };
	const result = await rpc.addItem(service, {
		orgId: args.orgId,
		name: args.name.trim(),
		category: args.category.trim() || null,
		unit: args.unit.trim() || null,
		tracksLot: args.tracksLot,
		tracksExpiration: args.tracksExpiration,
		serialized: args.serialized,
		serialNumber: args.serialized ? args.serialNumber.trim() || null : null,
		assignedName: args.serialized ? args.assignedName.trim() || null : null,
		callerId: args.callerId
	});
	return mapItemResult(result);
}

export async function updateItem(
	service: SupabaseClient,
	args: {
		orgId: string;
		itemId: string;
		tracksLot: boolean;
		tracksExpiration: boolean;
		serialized: boolean;
		serialNumber: string;
		assignedName: string;
		callerId: string;
	}
): Promise<ItemActionResult> {
	const result = await rpc.updateItem(service, {
		orgId: args.orgId,
		itemId: args.itemId,
		tracksLot: args.tracksLot,
		tracksExpiration: args.tracksExpiration,
		serialized: args.serialized,
		serialNumber: args.serialized ? args.serialNumber.trim() || null : null,
		assignedName: args.serialized ? args.assignedName.trim() || null : null,
		callerId: args.callerId
	});
	return mapItemResult(result);
}

export async function deleteItem(
	service: SupabaseClient,
	args: { orgId: string; itemId: string; callerId: string }
): Promise<ItemActionResult> {
	const result = await rpc.deleteItem(service, {
		orgId: args.orgId,
		itemId: args.itemId,
		callerId: args.callerId
	});
	return mapItemResult(result);
}

function mapItemResult(result: RpcResult): ItemActionResult {
	if (result.ok) return { ok: true };
	const labels: Record<string, string> = {
		not_an_active_admin: 'You must be an active admin to change the items catalog.',
		bad_name: 'Item name is required.',
		serial_required: 'A serialized item needs its serial number.',
		serial_taken: 'That serial number is already used by another item.',
		duplicate_item: 'An item with that name is already in the catalog.',
		item_not_found: 'That item is not in this agency.',
		has_stock: 'Delete the stock at every location for that item before deleting it.'
	};
	return { ok: false, error: labels[result.error ?? ''] ?? `Operation failed (${result.error}).` };
}