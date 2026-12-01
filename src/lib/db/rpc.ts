import type { SupabaseClient } from '@supabase/supabase-js';
import type { Result } from './supabase';

export type RpcResult = Result & {
	org_id?: string;
	member_id?: string;
	location_id?: string;
	item_id?: string;
	stock_id?: string;
	movement_id?: string;
	seal_event_id?: string;
	template_id?: string;
	section_id?: string;
	field_id?: string;
	line_id?: string;
	count?: number;
	// suggest_section_lines returns these extra arrays.
	placeholders?: unknown[];
	slots?: unknown[];
	seals?: unknown[];
};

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
		| {
				ok: boolean;
				error?: string;
				org_id?: string;
				member_id?: string;
				location_id?: string;
				item_id?: string;
				stock_id?: string;
				movement_id?: string;
				seal_event_id?: string;
				template_id?: string;
				section_id?: string;
				field_id?: string;
				line_id?: string;
				count?: number;
				placeholders?: unknown[];
				slots?: unknown[];
				seals?: unknown[];
			}
		| null;
	if (!single) return { ok: false, error: 'no_result' };
	if (single.ok) {
		return {
			ok: true,
			org_id: single.org_id,
			member_id: single.member_id,
			location_id: single.location_id,
			item_id: single.item_id,
			stock_id: single.stock_id,
			movement_id: single.movement_id,
			seal_event_id: single.seal_event_id,
			template_id: single.template_id,
			section_id: single.section_id,
			field_id: single.field_id,
			line_id: single.line_id,
			count: single.count,
			placeholders: single.placeholders,
			slots: single.slots,
			seals: single.seals
		};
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
	// (null = top level). Names, types, nesting, sort order and the
	// sealable flag are kept; duplicate sibling names are refused.
	// Seal numbers are never copied.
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
		args: {
			orgId: string;
			name: string;
			type: string;
			parentId: string | null;
			callerId: string;
			sealable?: boolean;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_location', {
			p_org: args.orgId,
			p_name: args.name,
			p_type: args.type,
			p_parent: args.parentId,
			p_caller: args.callerId,
			p_sealable: args.sealable ?? false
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
	// set_location_parent: re-parents a location. Every re-parent
	// writes one location_moves row in the same transaction
	// (sealable or not — spec: every container move is logged).
	// p_reason defaults to 'moved container'.
	async setLocationParent(
		client: SupabaseClient,
		args: {
			orgId: string;
			locationId: string;
			newParentId: string | null;
			callerId: string;
			reason?: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('set_location_parent', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_new_parent: args.newParentId,
			p_caller: args.callerId,
			p_reason: args.reason ?? null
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
	},
	// ============================================================
	// Items catalog RPCs (slice 03). All admin-gated: the app calls
	// them with the service-role client and passes p_caller = the
	// acting admin's user id.
	// ============================================================
	async addItem(
		client: SupabaseClient,
		args: {
			orgId: string;
			name: string;
			category: string | null;
			unit: string | null;
			tracksLot: boolean;
			tracksExpiration: boolean;
			serialized: boolean;
			serialNumber: string | null;
			assignedName: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_item', {
			p_org: args.orgId,
			p_name: args.name,
			p_category: args.category,
			p_unit: args.unit,
			p_tracks_lot: args.tracksLot,
			p_tracks_expiration: args.tracksExpiration,
			p_serialized: args.serialized,
			p_serial_number: args.serialNumber,
			p_assigned_name: args.assignedName,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async updateItem(
		client: SupabaseClient,
		args: {
			orgId: string;
			itemId: string;
			tracksLot: boolean;
			tracksExpiration: boolean;
			serialized: boolean;
			serialNumber: string | null;
			assignedName: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('update_item_settings', {
			p_org: args.orgId,
			p_item: args.itemId,
			p_tracks_lot: args.tracksLot,
			p_tracks_expiration: args.tracksExpiration,
			p_serialized: args.serialized,
			p_serial_number: args.serialNumber,
			p_assigned_name: args.assignedName,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async deleteItem(
		client: SupabaseClient,
		args: { orgId: string; itemId: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('delete_item', {
			p_org: args.orgId,
			p_item: args.itemId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// ============================================================
	// Placeholder + slot RPCs (slice 04). All admin-gated: the app
	// calls them with the service-role client and passes p_caller
	// = the acting admin's user id.
	// ============================================================
	async addPlaceholder(
		client: SupabaseClient,
		args: {
			orgId: string;
			locationId: string;
			itemId: string;
			quantity: number;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_placeholder', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_item: args.itemId,
			p_quantity: args.quantity,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async deletePlaceholder(
		client: SupabaseClient,
		args: { orgId: string; placeholderId: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('delete_placeholder', {
			p_org: args.orgId,
			p_placeholder: args.placeholderId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async addSlot(
		client: SupabaseClient,
		args: {
			orgId: string;
			locationId: string;
			quantity: number;
			allowedItemIds: string[];
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_slot', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_quantity: args.quantity,
			p_allowed_items: args.allowedItemIds,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async updateSlot(
		client: SupabaseClient,
		args: {
			orgId: string;
			slotId: string;
			quantity: number;
			allowedItemIds: string[];
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('update_slot', {
			p_org: args.orgId,
			p_slot: args.slotId,
			p_quantity: args.quantity,
			p_allowed_items: args.allowedItemIds,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async setSlotItem(
		client: SupabaseClient,
		args: { orgId: string; slotId: string; currentItem: string | null; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('set_slot_item', {
			p_org: args.orgId,
			p_slot: args.slotId,
			p_current_item: args.currentItem,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async deleteSlot(
		client: SupabaseClient,
		args: { orgId: string; slotId: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('delete_slot', {
			p_org: args.orgId,
			p_slot: args.slotId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// ============================================================
	// Seal RPCs (slice 05). All admin-gated: the app calls them
	// with the service-role client and passes p_caller = the acting
	// admin's user id.
	// ============================================================
	async sealLocation(
		client: SupabaseClient,
		args: { orgId: string; locationId: string; sealNumber: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('seal_location', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_seal_number: args.sealNumber,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async breakSeal(
		client: SupabaseClient,
		args: { orgId: string; locationId: string; reason: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('break_seal', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_reason: args.reason,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async setSealable(
		client: SupabaseClient,
		args: { orgId: string; locationId: string; sealable: boolean; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('set_sealable', {
			p_org: args.orgId,
			p_location: args.locationId,
			p_sealable: args.sealable,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// ============================================================
	// Check template RPCs (slice 06). All admin-gated: the app calls
	// them with the service-role client and passes p_caller = the
	// acting admin's user id; the database gate still enforces it.
	// ============================================================
	async createCheckTemplate(
		client: SupabaseClient,
		args: {
			orgId: string;
			name: string;
			targetLocationId: string;
			assignedRole: string;
			categoryFilter: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('create_check_template', {
			p_org: args.orgId,
			p_name: args.name,
			p_target_location: args.targetLocationId,
			p_assigned_role: args.assignedRole,
			p_category_filter: args.categoryFilter,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async updateCheckTemplate(
		client: SupabaseClient,
		args: {
			orgId: string;
			templateId: string;
			name: string;
			targetLocationId: string;
			assignedRole: string;
			categoryFilter: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('update_check_template', {
			p_org: args.orgId,
			p_template: args.templateId,
			p_name: args.name,
			p_target_location: args.targetLocationId,
			p_assigned_role: args.assignedRole,
			p_category_filter: args.categoryFilter,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async deleteCheckTemplate(
		client: SupabaseClient,
		args: { orgId: string; templateId: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('delete_check_template', {
			p_org: args.orgId,
			p_template: args.templateId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// p_options holds pick-list values, newline separated; the RPC
	// folds them into the stored comma-separated form.
	async addTemplateField(
		client: SupabaseClient,
		args: {
			orgId: string;
			templateId: string;
			label: string;
			fieldType: string;
			options: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_template_field', {
			p_org: args.orgId,
			p_template: args.templateId,
			p_label: args.label,
			p_field_type: args.fieldType,
			p_options: args.options,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// delete_template_field takes p_field.
	// NOTE: the field's own org id is looked up by the RPC.
	async deleteTemplateField(
		client: SupabaseClient,
		args: { orgId: string; fieldId: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('delete_template_field', {
			p_org: args.orgId,
			p_field: args.fieldId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async addTemplateSection(
		client: SupabaseClient,
		args: {
			orgId: string;
			templateId: string;
			sublocationId: string | null;
			categoryScope: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_template_section', {
			p_org: args.orgId,
			p_template: args.templateId,
			p_sublocation: args.sublocationId,
			p_category_scope: args.categoryScope,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// delete_template_section takes p_section.
	// NOTE: the section's own org id is looked up by the RPC.
	async deleteTemplateSection(
		client: SupabaseClient,
		args: { orgId: string; sectionId: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('delete_template_section', {
			p_org: args.orgId,
			p_section: args.sectionId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async addTemplateLine(
		client: SupabaseClient,
		args: {
			orgId: string;
			templateId: string;
			sectionId: string;
			lineType: string;
			label: string;
			amberBelow: number | null;
			redBelow: number | null;
			slotId: string | null;
			sealableLocationId: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_template_line', {
			p_org: args.orgId,
			p_template: args.templateId,
			p_section: args.sectionId,
			p_line_type: args.lineType,
			p_label: args.label,
			p_amber_below: args.amberBelow,
			p_red_below: args.redBelow,
			p_slot: args.slotId,
			p_sealable_location: args.sealableLocationId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// delete_template_line takes p_line.
	// NOTE: the line's own org id is looked up by the RPC.
	async deleteTemplateLine(
		client: SupabaseClient,
		args: { orgId: string; lineId: string; callerId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('delete_template_line', {
			p_org: args.orgId,
			p_line: args.lineId,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	// suggest_section_lines: read-only pre-fill helper. Not
	// admin-gated (any active member may call it): it returns the
	// sublocation's placeholders, slots and sealable children so
	// the editor can pre-fill suggested lines when a section is
	// added. Returns the jsonb status object directly.
	async suggestSectionLines(
		client: SupabaseClient,
		args: { orgId: string; templateId: string; sectionId: string }
	): Promise<RpcResult> {
		const res = await client.rpc('suggest_section_lines', {
			p_org: args.orgId,
			p_template: args.templateId,
			p_section: args.sectionId
		});
		return extract(res as unknown as R);
	},
	// ============================================================
	// Stock RPCs (slice 03). add_stock / move_stock / remove_stock
	// each write their stock_movements row and update stock in one
	// transaction; lot and expiration travel with a move.
	// ============================================================
	async addStock(
		client: SupabaseClient,
		args: {
			orgId: string;
			itemId: string;
			locationId: string;
			manufacturer: string | null;
			distributor: string | null;
			lot: string | null;
			expiration: string | null;
			quantity: number;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('add_stock', {
			p_org: args.orgId,
			p_item: args.itemId,
			p_location: args.locationId,
			p_manufacturer: args.manufacturer,
			p_distributor: args.distributor,
			p_lot: args.lot,
			p_expiration: args.expiration,
			p_quantity: args.quantity,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async moveStock(
		client: SupabaseClient,
		args: {
			orgId: string;
			itemId: string;
			fromLocationId: string;
			toLocationId: string;
			quantity: number;
			lot: string | null;
			expiration: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('move_stock', {
			p_org: args.orgId,
			p_item: args.itemId,
			p_from: args.fromLocationId,
			p_to: args.toLocationId,
			p_quantity: args.quantity,
			p_lot: args.lot,
			p_expiration: args.expiration,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	},
	async removeStock(
		client: SupabaseClient,
		args: {
			orgId: string;
			itemId: string;
			locationId: string;
			quantity: number;
			reason: string;
			lot: string | null;
			expiration: string | null;
			callerId: string;
		}
	): Promise<RpcResult> {
		const res = await client.rpc('remove_stock', {
			p_org: args.orgId,
			p_item: args.itemId,
			p_location: args.locationId,
			p_quantity: args.quantity,
			p_reason: args.reason,
			p_lot: args.lot,
			p_expiration: args.expiration,
			p_caller: args.callerId
		});
		return extract(res as unknown as R);
	}
};
