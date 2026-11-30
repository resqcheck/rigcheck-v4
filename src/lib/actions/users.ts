import type { SupabaseClient } from '@supabase/supabase-js';
import { authEmail, type Org } from '#lib/db/supabase';
import { rpc, type RpcResult } from '#lib/db/rpc';
import { USERNAME_RE, ROLE_OPTIONS, PASSWORD_MIN, type Role } from '#lib/auth-helpers';

export type UserActionResult =
	| { ok: true; message?: string; temporaryPassword?: string; accessToken?: string; accessExpiresIn?: number }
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

export async function changeOwnPassword(
	userClient: SupabaseClient,
	args: {
		currentPassword: string;
		newPassword: string;
		confirm: string;
		email: string;
	}
): Promise<UserActionResult> {
	if (!args.currentPassword) return { ok: false, error: 'Current password is required.' };
	if (args.newPassword !== args.confirm) {
		return { ok: false, error: 'New password and confirmation do not match.' };
	}
	if (args.newPassword.length < PASSWORD_MIN) {
		return { ok: false, error: `Password must be at least ${PASSWORD_MIN} characters.` };
	}
	if (args.newPassword === args.currentPassword) {
		return { ok: false, error: 'New password must differ from the current one.' };
	}
	// Verify the current password server-side by attempting a real
	// sign-in with it. A wrong password fails here and nothing is
	// touched. The userClient is bound to the caller's session, so a
	// successful change keeps them signed in.
	const { data: signIn, error: signInError } = await userClient.auth.signInWithPassword({
		email: args.email,
		password: args.currentPassword
	});
	if (signInError || !signIn.session) {
		return { ok: false, error: 'Current password is incorrect.' };
	}
	const { error } = await userClient.auth.updateUser({ password: args.newPassword });
	if (error) {
		return { ok: false, error: `Could not change password (${error.message}).` };
	}
	// GoTrue invalidates all of the user's sessions when the password
	// changes, so the token we just signed in with is already dead.
	// Sign in again with the NEW password to get a fresh, valid JWT
	// for the caller's stored session (e.g. the sb-access-token cookie).
	const { data: newSignIn, error: newSignInError } = await userClient.auth.signInWithPassword({
		email: args.email,
		password: args.newPassword
	});
	if (newSignInError || !newSignIn.session) {
		return { ok: false, error: 'Password changed, but the sign-in refresh failed. Sign in again.' };
	}
	return {
		ok: true,
		message: 'Password changed.',
		accessToken: newSignIn.session.access_token,
		accessExpiresIn: newSignIn.session.expires_in
	};
}

// Short readable password: 3 lowercase words joined by dashes plus 2 digits,
// e.g. "maple-river-stone-42".
const WORDS = [
	'apple', 'arrow', 'asper', 'aster', 'atlas', 'aztec', 'amber', 'andes', 'anvil', 'apex', 'arc', 'armor', 'ash', 'atom', 'aural', 'aval', 'axis', 'beach', 'beacon', 'beaker', 'beam', 'berry', 'bevel', 'blade', 'blaze', 'bloom', 'bolt', 'brave', 'breach', 'brick', 'bridle', 'brook', 'burst', 'cable', 'camel', 'canyon', 'cargo', 'cedar', 'charm', 'chime', 'cipher', 'cliff', 'cloud', 'coach', 'cobalt', 'compass', 'copper', 'crane', 'crater', 'delta', 'dome', 'drift', 'dune', 'ember', 'echo', 'elk', 'fable', 'falcon', 'fjord', 'flint', 'frost', 'galley', 'garden', 'harbor', 'harpy', 'hazel', 'helix', 'heron', 'hiker', 'hull', 'husk', 'ice', 'inlet', 'iris', 'jade', 'jazz', 'jinx', 'jot', 'kayak', 'keel', 'kestrel', 'knot', 'koran', 'lagoon', 'larch', 'laser', 'ledge', 'lotus', 'lumen', 'lunar', 'marble', 'maple', 'marlin', 'meadow', 'mercy', 'moss', 'mustang', 'nimbus', 'noble', 'nomad', 'nova', 'nurse', 'oasis', 'ocean', 'onyx', 'orbit', 'osprey', 'panda', 'pavilion', 'pearl', 'pelican', 'pewter', 'pine', 'plume', 'polar', 'prairie', 'quartz', 'quill', 'quorum', 'river', 'ridge', 'ripple', 'rock', 'rose', 'runway', 'sage', 'sailor', 'sand', 'scarlet', 'seal', 'siren', 'slate', 'spire', 'spruce', 'star', 'stone', 'storm', 'tide', 'torque', 'tower', 'trail', 'trill', 'tundra', 'veil', 'violet', 'viper', 'voyage', 'wagon', 'walrus', 'water', 'whale', 'willow', 'zephyr', 'zinc'];

export function generateShortReadablePassword(): string {
	const words: string[] = [];
	for (let i = 0; i < 3; i++) {
		words.push(WORDS[globalThis.crypto.getRandomValues(new Uint32Array(1))[0] % WORDS.length]);
	}
	const digits = globalThis.crypto.getRandomValues(new Uint32Array(2));
	const twoDigits = String(digits[0] % 10) + String(digits[1] % 10);
	return `${words.join('-')}-${twoDigits}`;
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
	args: { orgId: string; targetUserId: string; callerId: string; newPassword?: string }
): Promise<UserActionResult> {
	// Admins reset other users' passwords, never their own — self-resets go
	// through the "Change password" section on /account instead.
	if (args.targetUserId === args.callerId) {
		return { ok: false, error: 'You cannot reset your own password. Use "Change password" on the My account page instead.' };
	}
	const temporaryPassword = args.newPassword && args.newPassword.length > 0 ? args.newPassword : generateShortReadablePassword();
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

	// Ban the auth user when deactivating so sign-in is refused at the auth
	// layer too. Go duration format: ~5 years in hours.
	const banDuration = args.active ? 'none' : '43800h';
	const updated = await service.auth.admin.updateUserById(args.targetUserId, {
		ban_duration: banDuration
	});
	if (updated.error) {
		return {
			ok: false,
			error: args.active
				? 'Reactivated, but could not unban the account.'
				: 'Deactivated, but could not ban the account.'
		};
	}
	return { ok: true };
}

function mapResult(result: RpcResult, labels: Record<string, string>): UserActionResult {
	if (result.ok) return { ok: true };
	const label = labels[result.error ?? ''] ?? `Operation failed (${result.error}).`;
	return { ok: false, error: label };
}
