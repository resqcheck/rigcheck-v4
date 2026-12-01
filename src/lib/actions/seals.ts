import type { SupabaseClient } from '@supabase/supabase-js';
import { rpc, type RpcResult } from '#lib/db/rpc';

export type SealActionResult = { ok: true; message?: string } | { ok: false; error: string };

// Seal RPCs run under service_role. The acting admin's user id is
// passed as p_caller so the database admin gate still enforces
// admin-only; the UI hiding of the edit controls is just convenience.

export async function sealLocation(
	service: SupabaseClient,
	args: { orgId: string; locationId: string; sealNumber: string; callerId: string }
): Promise<SealActionResult> {
	if (!args.sealNumber.trim()) return { ok: false, error: 'Seal number is required.' };
	const result = await rpc.sealLocation(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		sealNumber: args.sealNumber.trim(),
		callerId: args.callerId
	});
	return mapSealResult(result);
}

export async function breakSeal(
	service: SupabaseClient,
	args: { orgId: string; locationId: string; reason: string; callerId: string }
): Promise<SealActionResult> {
	if (!args.reason.trim()) return { ok: false, error: 'Reason is required.' };
	const result = await rpc.breakSeal(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		reason: args.reason.trim(),
		callerId: args.callerId
	});
	return mapSealResult(result);
}

export async function setSealable(
	service: SupabaseClient,
	args: { orgId: string; locationId: string; sealable: boolean; callerId: string }
): Promise<SealActionResult> {
	const result = await rpc.setSealable(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		sealable: args.sealable,
		callerId: args.callerId
	});
	return mapSealResult(result);
}

function mapSealResult(result: RpcResult): SealActionResult {
	if (result.ok) return { ok: true };
	const labels: Record<string, string> = {
		not_an_active_admin: 'You must be an active admin to manage seals.',
		location_not_found: 'That location is not in this agency.',
		not_sealable: 'That location is not marked as sealable.',
		no_current_seal: 'That location has no current seal to break.',
		missing_reason: 'A reason is required to break a seal.',
		bad_seal_number: 'Seal number is required.'
	};
	return { ok: false, error: labels[result.error ?? ''] ?? `Operation failed (${result.error}).` };
}
