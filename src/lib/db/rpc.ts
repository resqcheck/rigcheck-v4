import type { SupabaseClient } from '@supabase/supabase-js';
import type { Result } from './supabase';

export type RpcResult = Result & { org_id?: string; member_id?: string; location_id?: string };

type R = { data: unknown; error: { message?: string } | null };

function extract(result: R): RpcResult {
	if (result.error) {
		const msg = result.error.message ?? '';
		if (msg.includes('relation "public.rpc" does not exist') || msg.includes('relation')) {
			return { ok: false, error: 'rpc_missing' };
		}
		return { ok: false, error: msg || 'rpc_error' };
	}
	// PostgREST returns RPC row sets: data is an array of rows; our RPCs
	// each return exactly one jsonb status row.
	const rows = Array.isArray(result.data) ? result.data : [result.data];
	const single = (rows[0] ?? null) as
		| { ok: boolean; error?: string; org_id?: string; member_id?: string; location_id?: string }
		| null;
	if (!single) return { ok: false, error: 'no_result' };
	if (single.ok) {
		return { ok: true, org_id: single.org_id, member_id: single.member_id, location_id: single.location_id };
	}
	return { ok: false, error: single.error ?? 'unknown' };
}

export const rpc = {
	async createAgencyUser(
		client: SupabaseClient,
		args: { code: string; name: string; username: string; displayName: string; userId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('create_agency_user', {
			p_code: args.code,
			p_name: args.name,
			p_username: args.username,
			p_display_name: args.displayName,
			p_user_id: args.userId
		});
		return extract(res as unknown as R);
	},
	async addOrgMember(
		client: SupabaseClient,
		args: {
			orgId: string;
			userId: string;
			username: string;
			displayName: string;
			role: string;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_org_member', {
			p_org: args.orgId,
			p_user_id: args.userId,
			p_username: args.username,
			p_display_name: args.displayName,
			p_role: args.role,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async setOrgMemberRole(
		client: SupabaseClient,
		args: { orgId: string; targetUserId: string; newRole: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('set_org_member_role', {
			p_org: args.orgId,
			p_target: args.targetUserId,
			p_new_role: args.newRole,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async setOrgMemberActive(
		client: SupabaseClient,
		args: { orgId: string; targetUserId: string; active: boolean; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('set_org_member_active', {
			p_org: args.orgId,
			p_target: args.targetUserId,
			p_active: args.active,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async setOrgMemberPassword(
		client: SupabaseClient,
		args: { orgId: string; targetUserId: string; newPassword: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('set_org_member_password', {
			p_org: args.orgId,
			p_target: args.targetUserId,
			p_new_password: args.newPassword,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// ============================================================
	// Location tree RPCs (slice 02). All admin-gated: the app calls
	// them with the service-role client and passes p_caller = the
	// acting admin's user id.
	// ============================================================
	// Clone a location's layout: copies the whole subtree rooted at
	// locationId into a new root named newName under newParentId
	// (null = top level). Names, types, nesting and sort order are
	// kept; duplicate sibling names are refused.
	async cloneLocation(
		client: SupabaseClient,
		args: {
			orgId: string;
			locationId: string;
			newName: string;
			newParentId: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('clone_location', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_new_name: args.newName,
			p_new_parent: args.newParentId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async addLocation(
		client: SupabaseClient,
		args: { orgId: string; name: string; type: string; parentId: string | null; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('add_location', {
			p_org: args.orgId,
			p_name: args.name,
			p_type: args.type,
			p_parent: args.parentId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async renameLocation(
		client: SupabaseClient,
		args: { orgId: string; locationId: string; newName: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('rename_location', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_new_name: args.newName,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async setLocationParent(
		client: SupabaseClient,
		args: { orgId: string; locationId: string; newParentId: string | null; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('set_location_parent', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_new_parent: args.newParentId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async deleteLocation(
		client: SupabaseClient,
		args: { orgId: string; locationId: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('delete_location', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	}
};
