import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('#lib/db/supabase', () => ({
	getSupabaseService: vi.fn(),
	authEmail: (u: string, c: string) => `${u.toLowerCase()}@${c.toLowerCase()}.rigcheck.local`
}));

vi.mock('#lib/db/rpc', () => ({
	rpc: {
		createAgencyUser: vi.fn(),
		addOrgMember: vi.fn(),
		setOrgMemberRole: vi.fn(),
		setOrgMemberActive: vi.fn(),
		setOrgMemberPassword: vi.fn()
	}
}));

import {
	createUser,
	resetPassword,
	setMemberActive,
	changeRole,
	changeOwnPassword,
	generateTemporaryPassword,
	generateShortReadablePassword
} from '#lib/actions/users';
import { rpc } from '#lib/db/rpc';

function mockAdminUser(user: { id: string }) {
	return {
		createUser: vi.fn().mockResolvedValue({ error: null, data: { user } }),
		updateUserById: vi.fn().mockResolvedValue({ error: null, data: {} }),
		deleteUser: vi.fn().mockResolvedValue({ error: null })
	};
}

function mockService() {
	const admin = mockAdminUser({ id: 'new-user' });
	const service = {
		auth: { admin },
		from: vi.fn()
	} as unknown as SupabaseClient;
	return { service, admin };
}

describe('createUser', () => {
	it('creates the auth user then adds the org member', async () => {
		const { service } = mockService();
		vi.mocked(rpc.addOrgMember).mockResolvedValue({ ok: true, org_id: 'o', member_id: 'm' });
		const res = await createUser(service, {
			org: { id: 'org1', code: 'fda', name: 'FDA' },
			username: 'chuck',
			displayName: 'Chuck',
			password: 'secret123',
			role: 'admin',
			callerId: 'admin-user'
		});
		expect(res.ok).toBe(true);
		expect(rpc.addOrgMember).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ orgId: 'org1', userId: 'new-user', username: 'chuck', role: 'admin', callerId: 'admin-user' })
		);
	});

	it('deletes the auth user when the RPC fails with username_taken', async () => {
		const { service, admin } = mockService();
		vi.mocked(rpc.addOrgMember).mockResolvedValue({ ok: false, error: 'username_taken' });
		const res = await createUser(service, {
			org: { id: 'org1', code: 'fda', name: 'FDA' },
			username: 'taken',
			displayName: 'Taken',
			password: 'secret123',
			role: 'crew',
			callerId: 'admin-user'
		});
		expect(res.ok).toBe(false);
		expect((res as { error: string }).error).toContain('already taken');
		expect(admin.deleteUser).toHaveBeenCalledWith('new-user');
	});

	it('rejects a short password', async () => {
		const { service } = mockService();
		const res = await createUser(service, {
			org: { id: 'org1', code: 'fda', name: 'FDA' },
			username: 'chuck',
			displayName: 'Chuck',
			password: 'x',
			role: 'crew',
			callerId: 'admin-user'
		});
		expect(res.ok).toBe(false);
	});
});

describe('changeRole', () => {
	it('surfaces the last-admin lockout refusal', async () => {
		const { service } = mockService();
		vi.mocked(rpc.setOrgMemberRole).mockResolvedValue({ ok: false, error: 'last_admin_lockout' });
		const res = await changeRole(service, {
			orgId: 'org1',
			targetUserId: 'target',
			newRole: 'crew',
			callerId: 'me'
		});
		expect(res.ok).toBe(false);
		expect((res as { error: string }).error).toContain('at least one active admin');
	});
});

describe('setMemberActive', () => {
	it('bans the auth user when deactivating', async () => {
		const { service, admin } = mockService();
		vi.mocked(rpc.setOrgMemberActive).mockResolvedValue({ ok: true });
		await setMemberActive(service, { orgId: 'org1', targetUserId: 'target', active: false, callerId: 'me' });
		expect(admin.updateUserById).toHaveBeenCalledWith('target', { ban_duration: '43800h' });
	});

	it('unbans the auth user when reactivating', async () => {
		const { service, admin } = mockService();
		vi.mocked(rpc.setOrgMemberActive).mockResolvedValue({ ok: true });
		await setMemberActive(service, { orgId: 'org1', targetUserId: 'target', active: true, callerId: 'me' });
		expect(admin.updateUserById).toHaveBeenCalledWith('target', { ban_duration: 'none' });
	});
});

describe('resetPassword', () => {
	it('calls the admin API with the generated temporary password', async () => {
		const { service, admin } = mockService();
		vi.mocked(rpc.setOrgMemberPassword).mockResolvedValue({ ok: true });
		const res = await resetPassword(service, { orgId: 'org1', targetUserId: 'target', callerId: 'me' });
		expect(res.ok).toBe(true);
		const call = admin.updateUserById.mock.calls[0];
		expect(call[0]).toBe('target');
		expect(call[1].password).toBe((res as { temporaryPassword: string }).temporaryPassword);
	});
	it('refuses a self-reset before touching the DB or admin API', async () => {
		const { service, admin } = mockService();
		vi.mocked(rpc.setOrgMemberPassword).mockClear();
		const res = await resetPassword(service, { orgId: 'org1', targetUserId: 'me', callerId: 'me' });
		expect(res.ok).toBe(false);
		expect((res as { error: string }).error).toContain('Change my password');
		expect(rpc.setOrgMemberPassword).not.toHaveBeenCalled();
		expect(admin.updateUserById).not.toHaveBeenCalled();
	});

	it('uses a typed password when one is provided, otherwise generates one', async () => {
		const { service, admin } = mockService();
		vi.mocked(rpc.setOrgMemberPassword).mockResolvedValue({ ok: true });
		const res = await resetPassword(service, {
			orgId: 'org1',
			targetUserId: 'target',
			callerId: 'me',
			newPassword: 'typed-pw-12'
		});
		expect(res.ok).toBe(true);
		expect((res as { temporaryPassword: string }).temporaryPassword).toBe('typed-pw-12');
		expect(admin.updateUserById).toHaveBeenCalledWith('target', { password: 'typed-pw-12' });
	});

	it('rejects a typed password shorter than the DB minimum', async () => {
		const { service, admin } = mockService();
		vi.mocked(rpc.setOrgMemberPassword).mockResolvedValue({ ok: false, error: 'password_too_short' });
		const res = await resetPassword(service, {
			orgId: 'org1',
			targetUserId: 'target',
			callerId: 'me',
			newPassword: 'abcd12'
		});
		expect(res.ok).toBe(false);
		expect((res as { error: string }).error).toContain('at least 8 characters');
		expect(admin.updateUserById).not.toHaveBeenCalled();
	});
});

describe('changeOwnPassword', () => {
	function mockUserClient() {
		const signInWithPassword = vi.fn().mockResolvedValue({
			error: null,
			data: { session: { access_token: 'tok', refresh_token: 'ref' } }
		});
		const setSession = vi.fn().mockResolvedValue({ error: null });
		const updateUser = vi.fn().mockResolvedValue({ error: null, data: {} });
		const client = {
			auth: { signInWithPassword, setSession, updateUser }
		} as unknown as SupabaseClient;
		return { client, signInWithPassword, setSession, updateUser };
	}

	it('changes the password and surfaces the fresh session token for cookie refresh', async () => {
		const { client, signInWithPassword, updateUser } = mockUserClient();
		// The first sign-in verifies the current password; the second (after
		// the update) signs in with the new password because GoTrue kills
		// all sessions on a password change, so the first token is already
		// dead. The surfaced token must be the second one.
		signInWithPassword.mockImplementation((args: { password: string }) =>
			Promise.resolve({
				error: null,
				data: {
					session: {
						access_token: args.password === 'brand-new' ? 'tok-new' : 'tok',
						refresh_token: args.password === 'brand-new' ? 'ref-new' : 'ref',
						expires_in: 3600
					}
				}
			})
		);
		const res = await changeOwnPassword(client, {
			currentPassword: 'old',
			newPassword: 'brand-new',
			confirm: 'brand-new',
			email: 'admin@smk.rigcheck.local'
		});
		expect(res.ok).toBe(true);
		// The fresh access token is surfaced so the action can refresh the
		// stored token — GoTrue kills all sessions on a password change, so
		// the token from the first sign-in is already dead.
		if (res.ok) expect(res.accessToken).toBe('tok-new');
		expect(updateUser).toHaveBeenCalledWith({ password: 'brand-new' });
		expect(signInWithPassword).toHaveBeenCalledTimes(2);
	});

	it('rejects a wrong current password without touching the account', async () => {
		const { client, signInWithPassword, updateUser } = mockUserClient();
		signInWithPassword.mockResolvedValue({ error: { message: 'Invalid login credentials' }, data: {} });
		const res = await changeOwnPassword(client, {
			currentPassword: 'wrong',
			newPassword: 'brand-new',
			confirm: 'brand-new',
			email: 'admin@smk.rigcheck.local'
		});
		expect(res.ok).toBe(false);
		expect((res as { error: string }).error).toContain('Current password is incorrect.');
		expect(updateUser).not.toHaveBeenCalled();
	});

	it('rejects a mismatched confirmation', async () => {
		const { client, signInWithPassword } = mockUserClient();
		const res = await changeOwnPassword(client, {
			currentPassword: 'old',
			newPassword: 'brand-new',
			confirm: 'different',
			email: 'admin@smk.rigcheck.local'
		});
		expect(res.ok).toBe(false);
		expect(signInWithPassword).not.toHaveBeenCalled();
	});

	it('rejects a new password that equals the current one', async () => {
		const { client } = mockUserClient();
		const res = await changeOwnPassword(client, {
			currentPassword: 'old-password',
			newPassword: 'old-password',
			confirm: 'old-password',
			email: 'admin@smk.rigcheck.local'
		});
		expect(res.ok).toBe(false);
		expect((res as { error: string }).error).toContain('differ');
	});
});

it('generates a 12-char temporary password', () => {
	expect(generateTemporaryPassword()).toHaveLength(12);
});

it('generates a short readable password of the form word-word-word-NN', () => {
	const out = generateShortReadablePassword();
	expect(out).toMatch(/^[a-z]+-[a-z]+-[a-z]+-\d{2}$/);
});
