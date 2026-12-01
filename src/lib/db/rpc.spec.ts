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

	it('calls add_placeholder with the right params', async () => {
		const c = makeClient([{ ok: true, placeholder_id: 'ph1' }]);
		const res = await rpc.addPlaceholder(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			itemId: 'i1',
			quantity: 4,
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(c.rpc).toHaveBeenCalledWith(
			'add_placeholder',
			expect.objectContaining({ p_org: 'o', p_location: 'loc1', p_item: 'i1', p_quantity: 4, p_caller: 'admin' })
		);
	});

	it('maps add_placeholder bad_quantity refusal', async () => {
		const c = makeClient([{ ok: false, error: 'bad_quantity' }]);
		const res = await rpc.addPlaceholder(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			itemId: 'i1',
			quantity: 0,
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('bad_quantity');
	});

	it('calls delete_placeholder with the right params', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.deletePlaceholder(c as never, {
			orgId: 'o',
			placeholderId: 'ph1',
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'delete_placeholder',
			expect.objectContaining({ p_org: 'o', p_placeholder: 'ph1', p_caller: 'admin' })
		);
	});

	it('calls add_slot with allowed_item_ids array', async () => {
		const c = makeClient([{ ok: true, slot_id: 'sl1' }]);
		const res = await rpc.addSlot(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			quantity: 1,
			allowedItemIds: ['i1', 'i2'],
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(c.rpc).toHaveBeenCalledWith(
			'add_slot',
			expect.objectContaining({ p_org: 'o', p_location: 'loc1', p_quantity: 1, p_allowed_items: ['i1', 'i2'], p_caller: 'admin' })
		);
	});

	it('maps add_slot no_allowed_items refusal', async () => {
		const c = makeClient([{ ok: false, error: 'no_allowed_items' }]);
		const res = await rpc.addSlot(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			quantity: 1,
			allowedItemIds: [],
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('no_allowed_items');
	});

	it('calls update_slot with allowed_item_ids and quantity', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.updateSlot(c as never, {
			orgId: 'o',
			slotId: 'sl1',
			quantity: 2,
			allowedItemIds: ['i2'],
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'update_slot',
			expect.objectContaining({ p_org: 'o', p_slot: 'sl1', p_quantity: 2, p_allowed_items: ['i2'], p_caller: 'admin' })
		);
	});

	it('calls set_slot_item with a nullable current item', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.setSlotItem(c as never, {
			orgId: 'o',
			slotId: 'sl1',
			currentItem: null,
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'set_slot_item',
			expect.objectContaining({ p_org: 'o', p_slot: 'sl1', p_current_item: null, p_caller: 'admin' })
		);
	});

	it('maps set_slot_item item_not_allowed refusal', async () => {
		const c = makeClient([{ ok: false, error: 'item_not_allowed' }]);
		const res = await rpc.setSlotItem(c as never, {
			orgId: 'o',
			slotId: 'sl1',
			currentItem: 'i9',
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('item_not_allowed');
	});

	it('calls delete_slot with the right params', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.deleteSlot(c as never, {
			orgId: 'o',
			slotId: 'sl1',
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'delete_slot',
			expect.objectContaining({ p_org: 'o', p_slot: 'sl1', p_caller: 'admin' })
		);
	});

	it('calls seal_location with the right params', async () => {
		const c = makeClient([{ ok: true, seal_event_id: 'se1' }]);
		const res = await rpc.sealLocation(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			sealNumber: '5789',
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(res.seal_event_id).toBe('se1');
		expect(c.rpc).toHaveBeenCalledWith(
			'seal_location',
			expect.objectContaining({ p_org: 'o', p_location: 'loc1', p_seal_number: '5789', p_caller: 'admin' })
		);
	});

	it('maps seal_location not_sealable refusal', async () => {
		const c = makeClient([{ ok: false, error: 'not_sealable' }]);
		const res = await rpc.sealLocation(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			sealNumber: '5789',
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('not_sealable');
	});

	it('calls break_seal with the right params', async () => {
		const c = makeClient([{ ok: true, seal_event_id: 'se2' }]);
		await rpc.breakSeal(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			reason: 'opened on a call',
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'break_seal',
			expect.objectContaining({ p_org: 'o', p_location: 'loc1', p_reason: 'opened on a call', p_caller: 'admin' })
		);
	});

	it('maps break_seal no_current_seal refusal', async () => {
		const c = makeClient([{ ok: false, error: 'no_current_seal' }]);
		const res = await rpc.breakSeal(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			reason: 'reason',
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('no_current_seal');
	});

	it('calls set_sealable with the right params', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.setSealable(c as never, {
			orgId: 'o',
			locationId: 'loc1',
			sealable: true,
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'set_sealable',
			expect.objectContaining({ p_org: 'o', p_location: 'loc1', p_sealable: true, p_caller: 'admin' })
		);
	});

	it('calls create_check_template with the right params', async () => {
		const c = makeClient([{ ok: true, template_id: 't1' }]);
		const res = await rpc.createCheckTemplate(c as never, {
			orgId: 'o',
			name: '1A daily',
			targetLocationId: 'loc1',
			assignedRole: 'crew',
			categoryFilter: null,
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(res.template_id).toBe('t1');
		expect(c.rpc).toHaveBeenCalledWith(
			'create_check_template',
			expect.objectContaining({
				p_org: 'o',
				p_name: '1A daily',
				p_target_location: 'loc1',
				p_assigned_role: 'crew',
				p_category_filter: null,
				p_caller: 'admin'
			})
		);
	});

	it('maps create_check_template duplicate_name refusal', async () => {
		const c = makeClient([{ ok: false, error: 'duplicate_name' }]);
		const res = await rpc.createCheckTemplate(c as never, {
			orgId: 'o',
			name: '1A daily',
			targetLocationId: 'loc1',
			assignedRole: 'crew',
			categoryFilter: null,
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('duplicate_name');
	});

	it('calls update_check_template with a category filter for a partial check', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.updateCheckTemplate(c as never, {
			orgId: 'o',
			templateId: 't1',
			name: 'Repo partial',
			targetLocationId: 'loc2',
			assignedRole: 'supervisor',
			categoryFilter: 'IV and medication administration',
			callerId: 'admin'
		});
		expect(c.rpc).toHaveBeenCalledWith(
			'update_check_template',
			expect.objectContaining({
				p_template: 't1',
				p_target_location: 'loc2',
				p_assigned_role: 'supervisor',
				p_category_filter: 'IV and medication administration',
				p_caller: 'admin'
			})
		);
	});

	it('calls delete_check_template with the right params', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.deleteCheckTemplate(c as never, { orgId: 'o', templateId: 't1', callerId: 'admin' });
		expect(c.rpc).toHaveBeenCalledWith(
			'delete_check_template',
			expect.objectContaining({ p_org: 'o', p_template: 't1', p_caller: 'admin' })
		);
	});

	it('calls add_template_field with pick-list options', async () => {
		const c = makeClient([{ ok: true, field_id: 'f1' }]);
		const res = await rpc.addTemplateField(c as never, {
			orgId: 'o',
			templateId: 't1',
			label: 'Physical truck',
			fieldType: 'pick_list',
			options: 'A\nB\nC',
			callerId: 'admin'
		});
		expect(res.field_id).toBe('f1');
		expect(c.rpc).toHaveBeenCalledWith(
			'add_template_field',
			expect.objectContaining({
				p_template: 't1',
				p_label: 'Physical truck',
				p_field_type: 'pick_list',
				p_options: 'A\nB\nC',
				p_caller: 'admin'
			})
		);
	});

	it('calls delete_template_field with the right params', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.deleteTemplateField(c as never, { orgId: 'o', fieldId: 'f1', callerId: 'admin' });
		expect(c.rpc).toHaveBeenCalledWith(
			'delete_template_field',
			expect.objectContaining({ p_org: 'o', p_field: 'f1', p_caller: 'admin' })
		);
	});
	it('calls add_template_section with a sublocation scope', async () => {
		const c = makeClient([{ ok: true, section_id: 's1' }]);
		const res = await rpc.addTemplateSection(c as never, {
			orgId: 'o',
			templateId: 't1',
			sublocationId: 'loc1',
			categoryScope: null,
			callerId: 'admin'
		});
		expect(res.section_id).toBe('s1');
		expect(c.rpc).toHaveBeenCalledWith(
			'add_template_section',
			expect.objectContaining({
				p_template: 't1',
				p_sublocation: 'loc1',
				p_category_scope: null,
				p_caller: 'admin'
			})
		);
	});

	it('calls delete_template_section with the right params', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.deleteTemplateSection(c as never, { orgId: 'o', sectionId: 's1', callerId: 'admin' });
		expect(c.rpc).toHaveBeenCalledWith(
			'delete_template_section',
			expect.objectContaining({ p_org: 'o', p_section: 's1', p_caller: 'admin' })
		);
	});

	it('calls add_template_line with a number line and thresholds', async () => {
		const c = makeClient([{ ok: true, line_id: 'l1' }]);
		const res = await rpc.addTemplateLine(c as never, {
			orgId: 'o',
			templateId: 't1',
			sectionId: 's1',
			lineType: 'number',
			label: 'O2 psi',
			amberBelow: 1250,
			redBelow: 1000,
			slotId: null,
			sealableLocationId: null,
			callerId: 'admin'
		});
		expect(res.line_id).toBe('l1');
		expect(c.rpc).toHaveBeenCalledWith(
			'add_template_line',
			expect.objectContaining({
				p_section: 's1',
				p_line_type: 'number',
				p_label: 'O2 psi',
				p_amber_below: 1250,
				p_red_below: 1000,
				p_slot: null,
				p_sealable_location: null,
				p_caller: 'admin'
			})
		);
	});

	it('maps add_template_line not_sealable refusal for a seal line', async () => {
		const c = makeClient([{ ok: false, error: 'not_sealable' }]);
		const res = await rpc.addTemplateLine(c as never, {
			orgId: 'o',
			templateId: 't1',
			sectionId: 's1',
			lineType: 'seal',
			label: 'Cabinet 2',
			amberBelow: null,
			redBelow: null,
			slotId: null,
			sealableLocationId: 'loc9',
			callerId: 'admin'
		});
		expect((res as { error: string }).error).toBe('not_sealable');
	});

	it('calls delete_template_line with the right params', async () => {
		const c = makeClient([{ ok: true }]);
		await rpc.deleteTemplateLine(c as never, { orgId: 'o', lineId: 'l1', callerId: 'admin' });
		expect(c.rpc).toHaveBeenCalledWith(
			'delete_template_line',
			expect.objectContaining({ p_org: 'o', p_line: 'l1', p_caller: 'admin' })
		);
	});

	it('calls suggest_section_lines with template + section', async () => {
		const c = makeClient([
			{ ok: true, placeholders: [{ label: 'NRB' }], slots: [{ label: 'Scoop or Reeves' }], seals: [{ label: 'Med cabinet' }] }
		]);
		const res = await rpc.suggestSectionLines(c as never, { orgId: 'o', templateId: 't1', sectionId: 's1' });
		expect(res.ok).toBe(true);
		expect(c.rpc).toHaveBeenCalledWith(
			'suggest_section_lines',
			expect.objectContaining({ p_org: 'o', p_template: 't1', p_section: 's1' })
		);
	});
});


