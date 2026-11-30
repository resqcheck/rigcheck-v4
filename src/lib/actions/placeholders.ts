import type { SupabaseClient } from '@supabase/supabase-js';
import { rpc, type RpcResult } from '#lib/db/rpc';

export type PlaceholderActionResult = { ok: true; message?: string } | { ok: false; error: string };

// Placeholder + slot actions run under service_role (the only role
// that can write to the new tables via the admin-gated RPCs).
// The acting admin's user id is passed as p_caller so the
// database admin gate still enforces admin-only.

export async function addPlaceholder(
	service: SupabaseClient,
	args: {
		orgId: string;
		locationId: string;
		itemId: string;
		quantity: number;
		callerId: string;
	}
): Promise<PlaceholderActionResult> {
	if (!Number.isFinite(args.quantity) || args.quantity < 1) {
		return { ok: false, error: 'Expected quantity must be at least 1.' };
	}
	const result = await rpc.addPlaceholder(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		itemId: args.itemId,
		quantity: Math.floor(args.quantity),
		callerId: args.callerId
	});
	return mapPlaceholderResult(result);
}

export async function deletePlaceholder(
	service: SupabaseClient,
	args: { orgId: string; placeholderId: string; callerId: string }
): Promise<PlaceholderActionResult> {
	const result = await rpc.deletePlaceholder(service, args);
	return mapPlaceholderResult(result);
}

export async function addSlot(
	service: SupabaseClient,
	args: {
		orgId: string;
		locationId: string;
		quantity: number;
		allowedItemIds: string[];
		callerId: string;
	}
): Promise<PlaceholderActionResult> {
	if (!Number.isFinite(args.quantity) || args.quantity < 1) {
		return { ok: false, error: 'Expected quantity must be at least 1.' };
	}
	if (args.allowedItemIds.length < 1) {
		return { ok: false, error: 'Pick at least one allowed item for the slot.' };
	}
	const result = await rpc.addSlot(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		quantity: Math.floor(args.quantity),
		allowedItemIds: args.allowedItemIds,
		callerId: args.callerId
	});
	return mapPlaceholderResult(result);
}

export async function updateSlot(
	service: SupabaseClient,
	args: {
		orgId: string;
		slotId: string;
		quantity: number;
		allowedItemIds: string[];
		callerId: string;
	}
): Promise<PlaceholderActionResult> {
	if (!Number.isFinite(args.quantity) || args.quantity < 1) {
		return { ok: false, error: 'Expected quantity must be at least 1.' };
	}
	if (args.allowedItemIds.length < 1) {
		return { ok: false, error: 'Pick at least one allowed item for the slot.' };
	}
	const result = await rpc.updateSlot(service, {
		orgId: args.orgId,
		slotId: args.slotId,
		quantity: Math.floor(args.quantity),
		allowedItemIds: args.allowedItemIds,
		callerId: args.callerId
	});
	return mapPlaceholderResult(result);
}

export async function setSlotItem(
	service: SupabaseClient,
	args: { orgId: string; slotId: string; currentItem: string | null; callerId: string }
): Promise<PlaceholderActionResult> {
	const result = await rpc.setSlotItem(service, args);
	return mapPlaceholderResult(result);
}

export async function deleteSlot(
	service: SupabaseClient,
	args: { orgId: string; slotId: string; callerId: string }
): Promise<PlaceholderActionResult> {
	const result = await rpc.deleteSlot(service, args);
	return mapPlaceholderResult(result);
}

function mapPlaceholderResult(result: RpcResult): PlaceholderActionResult {
	if (result.ok) return { ok: true };
	const labels: Record<string, string> = {
		not_an_active_admin: 'You must be an active admin to manage placeholders and slots.',
		bad_quantity: 'Expected quantity must be at least 1.',
		location_not_found: 'Pick a location from this agency.',
		item_not_found: 'Pick an item from this agency catalog.',
		no_allowed_items: 'Pick at least one allowed item for the slot.',
		item_not_allowed: 'That item is not in the slot allowed list.',
		placeholder_not_found: 'That placeholder is not in this agency.',
		slot_not_found: 'That slot is not in this agency.'
	};
	return { ok: false, error: labels[result.error ?? ''] ?? `Operation failed (${result.error}).` };
}
