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

	it('calls add_item with the right params', async () => {
		const c = makeClient([{ ok: true, item_id: 'i1' }]);
		const res = await rpc.addItem(c as never, {
			orgId: 'o',
			name: 'Epinephrine 1 mg',
			category: 'medication',
			unit: 'vial',
			tracksLot: true,
			tracksExpiration: true,
			serialized: false,
			serialNumber: null,
			assignedName: null,
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(res.item_id).toBe('i1');
		expect(c.rpc).toHaveBeenCalledWith(
			'add_item',
			expect.objectContaining({ p_org: 'o', p_name: 'Epinephrine 1 mg', p_tracks_lot: true, p_serialized: false, p_caller: 'admin' })
		);
	});

	it('maps add_item duplicate_item refusal', async () => {
		const c = makeClient([{ ok: false, error: 'duplicate_item' }]);
		const res = await rpc.addItem(c as never, {
			orgId: 'o',
			name: 'Epinephrine 1 mg',
			category: null,
			unit: null,
			tracksLot: false,
			tracksExpiration: false,
			serialized: false,
			serialNumber: null,
			assignedName: null,
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('duplicate_item');
	});

	it('calls add_stock with the right params', async () => {
		const c = makeClient([{ ok: true, stock_id: 's1', movement_id: 'm1' }]);
		const res = await rpc.addStock(c as never, {
			orgId: 'o',
			itemId: 'i1',
			locationId: 'loc1',
			manufacturer: 'Smith',
			distributor: 'Jones',
			lot: 'L-99',
			expiration: '2027-01-01',
			quantity: 30,
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(res.stock_id).toBe('s1');
		expect(res.movement_id).toBe('m1');
		expect(c.rpc).toHaveBeenCalledWith(
			'add_stock',
			expect.objectContaining({ p_org: 'o', p_item: 'i1', p_location: 'loc1', p_quantity: 30, p_lot: 'L-99', p_caller: 'admin' })
		);
	});

	it('calls move_stock with lot and expiration traveling with the move', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.moveStock(c as never, {
			orgId: 'o',
			itemId: 'i1',
			fromLocationId: 'loc1',
			toLocationId: 'loc2',
			quantity: 2,
			lot: 'L-99',
			expiration: '2027-01-01',
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'move_stock',
			expect.objectContaining({ p_from: 'loc1', p_to: 'loc2', p_quantity: 2, p_lot: 'L-99', p_expiration: '2027-01-01' })
		);
	});

	it('maps remove_stock insufficient_stock refusal', async () => {
		const c = makeClient([{ ok: false, error: 'insufficient_stock' }]);
		const res = await rpc.removeStock(c as never, {
			orgId: 'o',
			itemId: 'i1',
			locationId: 'loc1',
			quantity: 99,
			reason: 'expired',
			lot: 'L-99',
			expiration: '2027-01-01',
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('insufficient_stock');
	});
});
