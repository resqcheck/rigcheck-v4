import type { SupabaseClient } from '@supabase/supabase-js';
import { rpc, type RpcResult } from '#lib/db/rpc';

export type CheckActionResult = { ok: true; message?: string } | { ok: false; error: string };

// Check template RPCs run under service_role. The acting admin's
// user id is passed as p_caller so the database admin gate still
// enforces admin-only; the UI hiding of the edit controls is just
// convenience.

export async function createCheckTemplate(
	service: SupabaseClient,
	args: {
		orgId: string;
		name: string;
		targetLocationId: string;
		assignedRole: string;
		categoryFilter: string | null;
		callerId: string;
	}
): Promise<CheckActionResult> {
	if (!args.name.trim()) return { ok: false, error: 'Name is required.' };
	if (!['crew', 'supervisor'].includes(args.assignedRole)) {
		return { ok: false, error: 'Assigned role must be crew or supervisor.' };
	}
	const result = await rpc.createCheckTemplate(service, {
		orgId: args.orgId,
		name: args.name.trim(),
		targetLocationId: args.targetLocationId,
		assignedRole: args.assignedRole,
		categoryFilter: args.categoryFilter,
		callerId: args.callerId
	});
	return mapCheckResult(result);
}

export async function updateCheckTemplate(
	service: SupabaseClient,
	args: {
		orgId: string;
		templateId: string;
		name: string;
		targetLocationId: string;
		assignedRole: string;
		categoryFilter: string | null;
		callerId: string;
	}
): Promise<CheckActionResult> {
	if (!args.name.trim()) return { ok: false, error: 'Name is required.' };
	if (!['crew', 'supervisor'].includes(args.assignedRole)) {
		return { ok: false, error: 'Assigned role must be crew or supervisor.' };
	}
	const result = await rpc.updateCheckTemplate(service, {
		orgId: args.orgId,
		templateId: args.templateId,
		name: args.name.trim(),
		targetLocationId: args.targetLocationId,
		assignedRole: args.assignedRole,
		categoryFilter: args.categoryFilter,
		callerId: args.callerId
	});
	return mapCheckResult(result);
}

export async function deleteCheckTemplate(
	service: SupabaseClient,
	args: { orgId: string; templateId: string; callerId: string }
): Promise<CheckActionResult> {
	const result = await rpc.deleteCheckTemplate(service, args);
	return mapCheckResult(result);
}

export async function addTemplateField(
	service: SupabaseClient,
	args: {
		orgId: string;
		templateId: string;
		label: string;
		fieldType: string;
		options: string | null;
		callerId: string;
	}
): Promise<CheckActionResult> {
	if (!args.label.trim()) return { ok: false, error: 'Field label is required.' };
	if (!['text', 'number', 'yes_no', 'pick_list'].includes(args.fieldType)) {
		return { ok: false, error: 'Invalid field type.' };
	}
	if (args.fieldType === 'pick_list' && !args.options?.trim()) {
		return { ok: false, error: 'Pick-list fields need at least one option.' };
	}
	const result = await rpc.addTemplateField(service, {
		orgId: args.orgId,
		templateId: args.templateId,
		label: args.label.trim(),
		fieldType: args.fieldType,
		options: args.options,
		callerId: args.callerId
	});
	return mapCheckResult(result);
}

export async function deleteTemplateField(
	service: SupabaseClient,
	args: { orgId: string; fieldId: string; callerId: string }
): Promise<CheckActionResult> {
	const result = await rpc.deleteTemplateField(service, args);
	return mapCheckResult(result);
}

export async function addTemplateSection(
	service: SupabaseClient,
	args: {
		orgId: string;
		templateId: string;
		sublocationId: string | null;
		categoryScope: string | null;
		callerId: string;
	}
): Promise<CheckActionResult> {
	if (!args.sublocationId && !args.categoryScope?.trim()) {
		return { ok: false, error: 'Pick a sublocation or a category scope.' };
	}
	if (args.sublocationId && args.categoryScope?.trim()) {
		return { ok: false, error: 'Pick either a sublocation or a category scope, not both.' };
	}
	const result = await rpc.addTemplateSection(service, {
		orgId: args.orgId,
		templateId: args.templateId,
		sublocationId: args.sublocationId,
		categoryScope: args.categoryScope,
		callerId: args.callerId
	});
	return mapCheckResult(result);
}

export async function deleteTemplateSection(
	service: SupabaseClient,
	args: { orgId: string; sectionId: string; callerId: string }
): Promise<CheckActionResult> {
	const result = await rpc.deleteTemplateSection(service, args);
	return mapCheckResult(result);
}

export async function addTemplateLine(
	service: SupabaseClient,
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
): Promise<CheckActionResult> {
	if (!args.label.trim()) return { ok: false, error: 'Line label is required.' };
	if (!['present', 'slot', 'number', 'seal', 'verify_contents'].includes(args.lineType)) {
		return { ok: false, error: 'Invalid line type.' };
	}
	if (args.lineType === 'number' && (args.amberBelow === null || args.redBelow === null)) {
		return { ok: false, error: 'Number lines need both an amber and a red threshold.' };
	}
	if (args.lineType === 'seal' && !args.sealableLocationId) {
		return { ok: false, error: 'Seal lines need a sealable sublocation.' };
	}
	if (args.lineType === 'slot' && !args.slotId) {
		return { ok: false, error: 'Slot lines need a slot.' };
	}
	const result = await rpc.addTemplateLine(service, {
		orgId: args.orgId,
		templateId: args.templateId,
		sectionId: args.sectionId,
		lineType: args.lineType,
		label: args.label.trim(),
		amberBelow: args.amberBelow,
		redBelow: args.redBelow,
		slotId: args.slotId,
		sealableLocationId: args.sealableLocationId,
		callerId: args.callerId
	});
	return mapCheckResult(result);
}

export async function deleteTemplateLine(
	service: SupabaseClient,
	args: { orgId: string; lineId: string; callerId: string }
): Promise<CheckActionResult> {
	const result = await rpc.deleteTemplateLine(service, args);
	return mapCheckResult(result);
}

export async function suggestSectionLines(
	service: SupabaseClient,
	args: { orgId: string; templateId: string; sectionId: string }
): Promise<RpcResult> {
	return rpc.suggestSectionLines(service, args);
}

function mapCheckResult(result: RpcResult): CheckActionResult {
	if (result.ok) return { ok: true };
	const labels: Record<string, string> = {
		not_an_active_admin: 'You must be an active admin to build checks.',
		bad_name: 'Name is required.',
		bad_role: 'Assigned role must be crew or supervisor.',
		location_not_found: 'That location is not in this agency.',
		duplicate_name: 'A check template with that name already exists in this agency.',
		template_not_found: 'That check template is not in this agency.',
		bad_label: 'Label is required.',
		bad_field_type: 'Invalid field type.',
		no_options: 'Pick-list fields need at least one option.',
		field_not_found: 'That field is not in this agency.',
		ambiguous_scope: 'Pick either a sublocation or a category scope, not both.',
		missing_scope: 'Pick a sublocation or a category scope.',
		not_in_target: 'That sublocation is not inside the template\'s target location.',
		section_not_found: 'That section is not in this agency.',
		bad_line_type: 'Invalid line type.',
		slot_not_found: 'That slot is not in this agency.',
		thresholds_required: 'Number lines need both an amber and a red threshold.',
		bad_thresholds: 'The amber threshold must be above the red threshold.',
		seal_location_required: 'Seal lines need a sealable sublocation.',
		not_sealable: 'That sublocation is not marked as sealable.',
		line_not_found: 'That line is not in this agency.'
	};
	return { ok: false, error: labels[result.error ?? ''] ?? `Operation failed (${result.error}).` };
}
