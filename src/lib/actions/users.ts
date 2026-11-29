import type { SupabaseClient } from '@supabase/supabase-js';
import { authEmail, type Org } from '#lib/db/supabase';
import { rpc, type RpcResult } from '#lib/db/rpc';
import { USERNAME_RE, ROLE_OPTIONS, PASSWORD_MIN, type Role } from '#lib/auth-helpers';

export type UserActionResult =
	| { ok: true; message?: string; temporaryPassword?: string }
	| { ok: false; error: string };

// RPCs run under service_role (the only role with DML on org_members).
// The acting admin's user id is passed as p_caller so the database
// admin gate (is_active_admin) still enforces admin-only. The UI
// hiding of the Users section is just convenience; this is the server-
// side enforcement.

export function generateTemporaryPassword(): string {
	const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
	let out = '';
	const arr = new Uint32Array(12);
	globalThis.crypto.getRandomValues(arr);
	for (let i = 0; i < 12; i++) out += chars[arr[i] % chars.length];
	return out;
}

export async function createUser(
	service: SupabaseClient,
	args: {
		org: Org;
		username: string;
		displayName: string;
		password: string;
		role: Role;
		callerId: string;
	}
): Promise<UserActionResult> {
	if (!USERNAME_RE.test(args.username)) {
		return { ok: false, error: 'Invalid username.' };
	}
	if (!args.displayName.trim()) {
		return { ok: false, error: 'Display name is required.' };
	}
	if (!ROLE_OPTIONS.includes(args.role)) {
		return { ok: false, error: 'Invalid role.' };
	}
	if (args.password.length < PASSWORD_MIN) {
		return { ok: false, error: `Password must be at least ${PASSWORD_MIN} characters.` };
	}

	const email = authEmail(args.username, args.org.code);
	const created = await service.auth.admin.createUser({
		email,
		password: args.password,
		email_confirm: true,
		user_metadata: {
			username: args.username,
			agency_code: args.org.code,
			display_name: args.displayName
		}
	});
	if (created.error || !created.data.user) {
		if (created.error?.message?.includes('already been registered')) {
			return { ok: false, error: 'A user with that username already exists in this agency.' };
		}
		return { ok: false, error: created.error?.message ?? 'Could not create user.' };
	}
	const userId = created.data.user.id;

	const result = await rpc.addOrgMember(service, {
		orgId: args.org.id,
		userId,
		username: args.username,
		displayName: args.displayName.trim(),
		role: args.role,
		callerId: args.callerId
	});
	if (!result.ok) {
		await service.auth.admin.deleteUser(userId);
		const msg =
			result.error === 'username_taken'
				? 'That username is already taken in this agency.'
				: result.error === 'not_an_active_admin'
					? 'You must be an active admin to add users.'
				: `Could not add the user (${result.error}).`;
		return { ok: false, error: msg };
	}
	return { ok: true };
}

export async function changeRole(
	service: SupabaseClient,
	args: { orgId: string; targetUserId: string; newRole: Role; callerId: string }
): Promise<UserActionResult> {
	if (!ROLE_OPTIONS.includes(args.newRole)) return { ok: false, error: 'Invalid role.' };
	const result = await rpc.setOrgMemberRole(service, {
		orgId: args.orgId,
		targetUserId: args.targetUserId,
		newRole: args.newRole,
		callerId: args.callerId
	});
	return mapResult(result, {
		last_admin_lockout:
			'Cannot change this admin role: the agency must keep at least one active admin.',
		cannot_demote_self: 'You cannot demote your own admin role.',
		member_not_found: 'That user is not in this agency.',
		bad_role: 'Invalid role.',
		not_an_active_admin: 'You must be an active admin to change roles.'
	});
}

export async function resetPassword(
	service: SupabaseClient,
	args: { orgId: string; targetUserId: string; callerId: string }
): Promise<UserActionResult> {
	const temporaryPassword = generateTemporaryPassword();
	const gate = await rpc.setOrgMemberPassword(service, {
		orgId: args.orgId,
		targetUserId: args.targetUserId,
		newPassword: temporaryPassword,
		callerId: args.callerId
	});
	if (!gate.ok) {
		return mapResult(gate, {
			member_not_found: 'That user is not in this agency.',
			not_an_active_admin: 'Only active admins can reset passwords.',
			password_too_short: 'Password must be at least 8 characters.'
		});
	}
	const updated = await service.auth.admin.updateUserById(args.targetUserId, {
		password: temporaryPassword
	});
	if (updated.error) {
		return { ok: false, error: `Could not reset password (${updated.error.message}).` };
	}
	return { ok: true, temporaryPassword };
}

export async function setMemberActive(
	service: SupabaseClient,
	args: { orgId: string; targetUserId: string; active: boolean; callerId: string }
): Promise<UserActionResult> {
	const result = await rpc.setOrgMemberActive(service, {
		orgId: args.orgId,
		targetUserId: args.targetUserId,
		active: args.active,
		callerId: args.callerId
	});
	if (!result.ok) {
		return mapResult(result, {
			last_admin_lockout:
				'Cannot deactivate this admin: the agency must keep at least one active admin.',
			cannot_deactivate_self: 'You cannot deactivate yourself.',
			member_not_found: 'That user is not in this agency.',
			not_an_active_admin: 'You must be an active admin to change status.'
		});
	}

	if (!args.active) {
		// Ban the auth user so sign-in is refused at the auth layer too.
		const banned = await service.auth.admin.updateUserById(args.targetUserId, {
			ban_duration: '43349:59:59'
		});
		if (banned.error) return { ok: false, error: 'Deactivated, but could not ban the account.' };
	} else {
		const unbanned = await service.auth.admin.updateUserById(args.targetUserId, {
			ban_duration: 'none'
		});
		if (unbanned.error) return { ok: false, error: 'Reactivated, but could not unban the account.' };
	}
	return { ok: true };
}

function mapResult(result: RpcResult, labels: Record<string, string>): UserActionResult {
	if (result.ok) return { ok: true };
	const label = labels[result.error ?? ''] ?? `Operation failed (${result.error}).`;
	return { ok: false, error: label };
}
