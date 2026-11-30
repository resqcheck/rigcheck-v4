import { describe, it, expect, vi } from 'vitest';
import { rpc } from '#lib/db/rpc';

type MockClient = {
	rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
};

function makeClient(rows: unknown[] = [], error?: unknown): MockClient {
	return {
		rpc: vi.fn().mockResolvedValue(error ? { data: null, error } : { data: rows, error: null })
	};
}

describe('rpc', () => {
	it('extracts a successful status object', async () => {
		const c = makeClient([{ ok: true, org_id: 'o1', member_id: 'm1' }]);
		const res = await rpc.createAgencyUser(c as never, {
			code: 'fda',
			name: 'FDA',
			username: 'chuck',
			displayName: 'Chuck',
			userId: 'u1'
		});
		expect(res.ok).toBe(true);
		expect(res.org_id).toBe('o1');
		expect(c.rpc).toHaveBeenCalledWith(
			'create_agency_user',
			expect.objectContaining({ p_user_id: 'u1', p_code: 'fda' })
		);
	});

	it('maps a failed status object to an error code', async () => {
		const c = makeClient([{ ok: false, error: 'agency_code_taken' }]);
		const res = await rpc.createAgencyUser(c as never, {
			code: 'fda',
			name: 'FDA',
			username: 'chuck',
			displayName: 'Chuck',
			userId: 'u1'
		});
		expect(res.ok).toBe(false);
		expect((res as { error: string }).error).toBe('agency_code_taken');
	});

	it('passes p_caller to add_org_member', async () => {
		const c = makeClient([{ ok: true, member_id: 'm' }]);
		await rpc.addOrgMember(c as never, {
			orgId: 'o',
			userId: 'u',
			username: 'x',
			displayName: 'X',
			role: 'crew',
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'add_org_member',
			expect.objectContaining({ p_caller: 'admin', p_org: 'o' })
		);
	});

	it('maps set_org_member_active errors through', async () => {
		const c = makeClient([{ ok: false, error: 'last_admin_lockout' }]);
		const res = await rpc.setOrgMemberActive(c as never, {
			orgId: 'o',
			targetUserId: 't',
			active: false,
			callerId: 'me'
		});
		expect((res as { error: string }).error).toBe('last_admin_lockout');
		expect(c.rpc).toHaveBeenCalledWith(
			'set_org_member_active',
			expect.objectContaining({ p_active: false, p_caller: 'me' })
		);
	});

	it('calls add_location with the right params', async () => {
		const c = makeClient([{ ok: true, location_id: 'loc1' }]);
		const res = await rpc.addLocation(c as never, {
			orgId: 'o',
			name: 'Headquarters',
			type: 'building',
			parentId: null,
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(res.location_id).toBe('loc1');
		expect(c.rpc).toHaveBeenCalledWith(
			'add_location',
			expect.objectContaining({ p_org: 'o', p_name: 'Headquarters', p_type: 'building', p_parent: null, p_caller: 'admin' })
		);
	});

	it('calls set_location_parent with a nullable parent', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.setLocationParent(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			newParentId: 'loc2',
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'set_location_parent',
			expect.objectContaining({ p_org: 'o', p_location: 'loc1', p_new_parent: 'loc2', p_caller: 'admin' })
		);
	});

	it('maps delete_location has_children refusal', async () => {
		const c = makeClient([{ ok: false, error: 'has_children' }]);
		const res = await rpc.deleteLocation(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('has_children');
	});

	it('calls clone_location with the right params and a nullable parent', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.cloneLocation(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			newName: 'Ambulance 1B',
			newParentId: null,
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'clone_location',
			expect.objectContaining({
				p_org: 'o',
				p_location: 'loc1',
				p_new_name: 'Ambulance 1B',
				p_new_parent: null,
				p_caller: 'admin'
			})
		);
	});

	it('maps clone_location duplicate_name refusal', async () => {
		const c = makeClient([{ ok: false, error: 'duplicate_name' }]);
		const res = await rpc.cloneLocation(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			newName: 'Ambulance 1B',
			newParentId: 'loc2',
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('duplicate_name');
	});
});
