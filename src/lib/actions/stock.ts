import type { SupabaseClient } from '@supabase/supabase-js';
import { rpc, type RpcResult } from '#lib/db/rpc';

export type StockActionResult = { ok: true; message?: string } | { ok: false; error: string };

export const STOCK_REMOVE_REASONS = ['expired', 'used', 'damaged', 'other'] as const;
export type StockRemoveReason = (typeof STOCK_REMOVE_REASONS)[number];

// Stock actions run under service_role (the only role that can write
// to stock / stock_movements via the admin-gated RPCs). The acting
// admin's user id is passed as p_caller so the database admin gate
// still enforces admin-only; each RPC writes its stock_movements row
// and updates stock in one transaction.

export async function addStock(
	service: SupabaseClient,
	args: {
		orgId: string;
		itemId: string;
		locationId: string;
		manufacturer: string;
		distributor: string;
		lot: string;
		expiration: string; // ISO date or '' when the item does not track expiration
		quantity: number;
		callerId: string;
	}
): Promise<StockActionResult> {
	if (!Number.isFinite(args.quantity) || args.quantity < 1) {
		return { ok: false, error: 'Quantity must be at least 1.' };
	}
	const result = await rpc.addStock(service, {
		orgId: args.orgId,
		itemId: args.itemId,
		locationId: args.locationId,
		manufacturer: args.manufacturer.trim() || null,
		distributor: args.distributor.trim() || null,
		lot: args.lot.trim() || null,
		expiration: args.expiration || null,
		quantity: Math.floor(args.quantity),
		callerId: args.callerId
	});
	return mapStockResult(result);
}

export async function moveStock(
	service: SupabaseClient,
	args: {
		orgId: string;
		itemId: string;
		fromLocationId: string;
		toLocationId: string;
		quantity: number;
		lot: string;
		expiration: string;
		callerId: string;
	}
): Promise<StockActionResult> {
	if (!Number.isFinite(args.quantity) || args.quantity < 1) {
		return { ok: false, error: 'Quantity must be at least 1.' };
	}
	const result = await rpc.moveStock(service, {
		orgId: args.orgId,
		itemId: args.itemId,
		fromLocationId: args.fromLocationId,
		toLocationId: args.toLocationId,
		quantity: Math.floor(args.quantity),
		lot: args.lot.trim() || null,
		expiration: args.expiration || null,
		callerId: args.callerId
	});
	return mapStockResult(result);
}

export async function removeStock(
	service: SupabaseClient,
	args: {
		orgId: string;
		itemId: string;
		locationId: string;
		quantity: number;
		reason: string;
		lot: string;
		expiration: string;
		callerId: string;
	}
): Promise<StockActionResult> {
	if (!Number.isFinite(args.quantity) || args.quantity < 1) {
		return { ok: false, error: 'Quantity must be at least 1.' };
	}
	if (!STOCK_REMOVE_REASONS.includes(args.reason as StockRemoveReason)) {
		return { ok: false, error: 'Pick a reason for the removal.' };
	}
	const result = await rpc.removeStock(service, {
		orgId: args.orgId,
		itemId: args.itemId,
		locationId: args.locationId,
		quantity: Math.floor(args.quantity),
		reason: args.reason,
		lot: args.lot.trim() || null,
		expiration: args.expiration || null,
		callerId: args.callerId
	});
	return mapStockResult(result);
}

function mapStockResult(result: RpcResult): StockActionResult {
	if (result.ok) return { ok: true };
	const labels: Record<string, string> = {
		not_an_active_admin: 'You must be an active admin to change stock.',
		bad_quantity: 'Quantity must be at least 1.',
		bad_reason: 'Pick a reason for the removal.',
		item_not_found: 'Pick an item from this agency.',
		location_not_found: 'Pick a location from this agency.',
		serialized_qty_must_be_one: 'Serialized items move one at a time.',
		same_location: 'Pick two different locations.',
		no_stock_at_source: 'There is no stock of that lot at the source location.',
		no_stock_at_location: 'There is no stock of that lot at that location.',
		insufficient_stock: 'There is not enough on hand for that quantity.'
	};
	return { ok: false, error: labels[result.error ?? ''] ?? `Operation failed (${result.error}).` };
}