import { fail, redirect } from '@sveltejs/kit';
import { userClientFromToken } from '#lib/cookie';
import { getSupabaseService, type OrgMember, type Org } from '#lib/db/supabase';
import { createUser, changeRole, resetPassword, setMemberActive } from '#lib/actions/users';
import { ROLE_OPTIONS, type Role } from '#lib/auth-helpers';

type Flash = { kind: 'ok' | 'error'; message: string; temporaryPassword?: string };

// Server-side admin gate: every action verifies the caller is an active
// admin of the org before touching any user. The acting user id is
// passed to the RPCs as p_caller so the database admin gate still
// enforces admin-only. The UI hiding of the Users section is just
// convenience; this is the real enforcement.
async function currentAdmin(ctx: { locals: { token?: string } }) {
	const token = ctx.locals.token;
	if (!token) redirect(302, '/login');
	const userClient = userClientFromToken(token!);
	// The user's own membership row. An org's admin rows are readable by
	// every member (RLS read policy), so the role check must look at the
	// caller's own row, not an arbitrary row from the org.
	const { data: meUser } = await userClient.auth.getUser();
	const myUserId = meUser.user?.id;
	const { data: rows, error: rowsErr } = myUserId
		? await userClient.from('org_members').select('*').eq('user_id', myUserId)
		: { data: undefined };
	if (rowsErr) console.warn('org_members member read failed:', rowsErr.message);
	const me = (rows?.[0] as OrgMember | undefined) ?? null;
	if (!me) redirect(302, '/login');
	if (me.role !== 'admin' || !me.active) redirect(302, '/home');

	const service = getSupabaseService();
	const { data: members } = await service
		.from('org_members')
		.select('*')
		.eq('org_id', me.org_id)
		.order('username');
	const { data: org } = await service.from('orgs').select('*').eq('id', me.org_id).maybeSingle();
	return { me, members: (members as OrgMember[]) ?? [], org: org as Org | null };
}

export async function load({ locals }: { locals: { token?: string } }) {
	const { me, members, org } = await currentAdmin({ locals });
	return { me, members, org };
}

export const actions = {
	create: async ({ request, locals }) => {
		const { me, org } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await createUser(service, {
			org: org ?? { id: me.org_id, code: '', name: '' },
			username: String(form.get('username') ?? '').trim().toLowerCase(),
			displayName: String(form.get('displayName') ?? ''),
			password: String(form.get('password') ?? ''),
			role: (ROLE_OPTIONS.includes(form.get('role') as Role) ? form.get('role') : 'crew') as Role,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/users');
	},

	changeRole: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const targetUserId = String(form.get('targetUserId') ?? '');
		const newRole = String(form.get('newRole') ?? '');
		if (!ROLE_OPTIONS.includes(newRole as Role)) {
			return fail(400, { flash: { kind: 'error', message: 'Invalid role.' } } as { flash?: Flash });
		}
		const service = getSupabaseService();
		const result = await changeRole(service, {
			orgId: me.org_id,
			targetUserId,
			newRole: newRole as Role,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/users');
	},

	resetPassword: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const targetUserId = String(form.get('targetUserId') ?? '');
		const newPassword = String(form.get('newPassword') ?? '').trim();
		const service = getSupabaseService();
		const result = await resetPassword(service, {
			orgId: me.org_id,
			targetUserId,
			callerId: me.user_id,
			newPassword: newPassword.length > 0 ? newPassword : undefined
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/users?tempPassword=' + encodeURIComponent(result.temporaryPassword ?? ''));
	},

	// Per-row "Reset password" link in the members table. No optional
	// password field here — the server generates a short readable one.
	rowResetPassword: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const targetUserId = String(form.get('targetUserId') ?? '');
		const service = getSupabaseService();
		const result = await resetPassword(service, { orgId: me.org_id, targetUserId, callerId: me.user_id });
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/users?tempPassword=' + encodeURIComponent(result.temporaryPassword ?? ''));
	},

	deactivate: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const targetUserId = String(form.get('targetUserId') ?? '');
		const service = getSupabaseService();
		const result = await setMemberActive(service, { orgId: me.org_id, targetUserId, active: false, callerId: me.user_id });
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/users');
	},

	reactivate: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const targetUserId = String(form.get('targetUserId') ?? '');
		const service = getSupabaseService();
		const result = await setMemberActive(service, { orgId: me.org_id, targetUserId, active: true, callerId: me.user_id });
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/users');
	}
};
