import type { SupabaseClient } from '@supabase/supabase-js';
import { rpc, type RpcResult } from '#lib/db/rpc';
import { LOCATION_TYPES, type LocationType } from '#lib/auth-helpers';

export type LocationActionResult = { ok: true; message?: string } | { ok: false; error: string };

// RPCs run under service_role (the only role that can write to the
// locations table via the admin-gated RPCs). The acting admin's
// user id is passed as p_caller so the database admin gate still
// enforces admin-only. The UI hiding of the edit controls is just
// convenience; this is the server-side enforcement.

export async function addLocation(
	service: SupabaseClient,
	args: {
		orgId: string;
		name: string;
		type: string;
		parentId: string | null;
		callerId: string;
		sealable?: boolean;
	}
): Promise<LocationActionResult> {
	if (!args.name.trim()) return { ok: false, error: 'Name is required.' };
	if (!LOCATION_TYPES.includes(args.type as LocationType)) {
		return { ok: false, error: 'Invalid location type.' };
	}
	const result = await rpc.addLocation(service, {
		orgId: args.orgId,
		name: args.name.trim(),
		type: args.type,
		parentId: args.parentId,
		callerId: args.callerId,
		sealable: args.sealable ?? false
	});
	return mapLocationResult(result);
}

export async function renameLocation(
	service: SupabaseClient,
	args: { orgId: string; locationId: string; newName: string; callerId: string }
): Promise<LocationActionResult> {
	if (!args.newName.trim()) return { ok: false, error: 'Name is required.' };
	const result = await rpc.renameLocation(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		newName: args.newName.trim(),
		callerId: args.callerId
	});
	return mapLocationResult(result);
}

export async function setLocationParent(
	service: SupabaseClient,
	args: {
		orgId: string;
		locationId: string;
		newParentId: string | null;
		callerId: string;
		reason?: string;
	}
): Promise<LocationActionResult> {
	const result = await rpc.setLocationParent(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		newParentId: args.newParentId,
		callerId: args.callerId,
		reason: args.reason
	});
	return mapLocationResult(result);
}

export async function deleteLocation(
	service: SupabaseClient,
	args: { orgId: string; locationId: string; callerId: string }
): Promise<LocationActionResult> {
	const result = await rpc.deleteLocation(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		callerId: args.callerId
	});
	return mapLocationResult(result);
}

// Clone a location's layout: copy the whole subtree rooted at
// locationId into a new root named newName under newParentId
// (null = top level). Names, types, nesting and sort order are
// kept; duplicate sibling names are refused by the RPC.
export async function cloneLocation(
	service: SupabaseClient,
	args: {
		orgId: string;
		locationId: string;
		newName: string;
		newParentId: string | null;
		callerId: string;
	}
): Promise<LocationActionResult> {
	if (!args.newName.trim()) return { ok: false, error: 'Name is required.' };
	const result = await rpc.cloneLocation(service, {
		orgId: args.orgId,
		locationId: args.locationId,
		newName: args.newName.trim(),
		newParentId: args.newParentId,
		callerId: args.callerId
	});
	return mapLocationResult(result);
}

function mapLocationResult(result: RpcResult): LocationActionResult {
	if (result.ok) return { ok: true };
	const labels: Record<string, string> = {
		not_an_active_admin: 'You must be an active admin to change locations.',
		bad_name: 'Name is required.',
		bad_type: 'Invalid location type.',
		parent_not_found: 'That parent location is not in this agency.',
		location_not_found: 'That location is not in this agency.',
		cycle: 'A location cannot be moved under itself or one of its own sublocations.',
		has_children: 'Delete the sublocations under it first.',
		duplicate_name: 'A location with that name already exists under that parent.',
		unique_violation: 'Something went wrong creating the location.'
	};
	return { ok: false, error: labels[result.error ?? ''] ?? `Operation failed (${result.error}).` };
}
