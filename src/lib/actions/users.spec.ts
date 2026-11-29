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

import { createUser, resetPassword, setMemberActive, changeRole, generateTemporaryPassword } from '#lib/actions/users';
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
		expect(admin.updateUserById).toHaveBeenCalledWith('target', { ban_duration: '43349:59:59' });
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
});

it('generates a 12-char temporary password', () => {
	expect(generateTemporaryPassword()).toHaveLength(12);
});
