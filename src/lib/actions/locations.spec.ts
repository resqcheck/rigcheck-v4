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
		setOrgMemberPassword: vi.fn(),
		cloneLocation: vi.fn(),
		addLocation: vi.fn(),
		setLocationParent: vi.fn()
	}
}));

import { cloneLocation, addLocation, setLocationParent } from '#lib/actions/locations';
import { rpc } from '#lib/db/rpc';

function mockService() {
	return {
		from: vi.fn()
	} as unknown as SupabaseClient;
}

describe('cloneLocation (actions)', () => {
	it('trims the new name before passing it to the RPC', async () => {
		const service = mockService();
		vi.mocked(rpc.cloneLocation).mockResolvedValue({ ok: true });
		const res = await cloneLocation(service, {
			orgId: 'o',
			locationId: 'loc1',
			newName: '  Ambulance 1B  ',
			newParentId: null,
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(rpc.cloneLocation).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ orgId: 'o', locationId: 'loc1', newName: 'Ambulance 1B', newParentId: null, callerId: 'admin' })
		);
	});

	it('rejects an empty name without calling the RPC', async () => {
		const service = mockService();
		const res = await cloneLocation(service, {
			orgId: 'o',
			locationId: 'loc1',
			newName: '   ',
			newParentId: null,
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Name is required.' });
		expect(rpc.cloneLocation).not.toHaveBeenCalled();
	});

	it('maps a duplicate_name refusal to the user-facing label', async () => {
		const service = mockService();
		vi.mocked(rpc.cloneLocation).mockResolvedValue({ ok: false, error: 'duplicate_name' });
		const res = await cloneLocation(service, {
			orgId: 'o',
			locationId: 'loc1',
			newName: 'Ambulance 1B',
			newParentId: 'loc2',
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'A location with that name already exists under that parent.' });
	});
});

describe('addLocation (actions)', () => {
	it('passes the sealable flag through to the RPC', async () => {
		const service = mockService();
		vi.mocked(rpc.addLocation).mockResolvedValue({ ok: true });
		const res = await addLocation(service, {
			orgId: 'o',
			name: 'Internal cabinet 2',
			type: 'cabinet',
			parentId: 'loc1',
			callerId: 'admin',
			sealable: true
		});
		expect(res.ok).toBe(true);
		expect(rpc.addLocation).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ orgId: 'o', sealable: true, callerId: 'admin' })
		);
	});

	it('defaults sealable to false when omitted', async () => {
		const service = mockService();
		vi.mocked(rpc.addLocation).mockResolvedValue({ ok: true });
		await addLocation(service, {
			orgId: 'o',
			name: 'Bin 3',
			type: 'bin',
			parentId: null,
			callerId: 'admin'
		});
		expect(rpc.addLocation).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ sealable: false })
		);
	});
});

describe('setLocationParent (actions)', () => {
	it('passes the reason through to the RPC for container moves', async () => {
		const service = mockService();
		vi.mocked(rpc.setLocationParent).mockResolvedValue({ ok: true });
		const res = await setLocationParent(service, {
			orgId: 'o',
			locationId: 'loc1',
			newParentId: 'loc2',
			callerId: 'admin',
			reason: 'Medication insert 9 moved to Ambulance 1A'
		});
		expect(res.ok).toBe(true);
		expect(rpc.setLocationParent).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				orgId: 'o',
				locationId: 'loc1',
				newParentId: 'loc2',
				callerId: 'admin',
				reason: 'Medication insert 9 moved to Ambulance 1A'
			})
		);
	});
});