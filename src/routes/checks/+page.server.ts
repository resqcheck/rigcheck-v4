import { fail, redirect } from '@sveltejs/kit';
import { userClientFromToken } from '#lib/cookie';
import { getSupabaseService, type OrgMember, type Org } from '#lib/db/supabase';
import type { LocationRow } from '#lib/locations';
import {
	createCheckTemplate,
	updateCheckTemplate,
	deleteCheckTemplate,
	addTemplateField,
	deleteTemplateField,
	addTemplateSection,
	deleteTemplateSection,
	addTemplateLine,
	deleteTemplateLine
} from '#lib/actions/checks';

type Flash = { kind: 'ok' | 'error'; message: string };

// Row shapes read back from the DB.
export interface TemplateRow {
	id: string;
	org_id: string;
	name: string;
	target_location_id: string;
	assigned_role: string;
	category_filter: string | null;
	created_at: string;
	updated_at: string;
}

export interface FieldRow {
	id: string;
	org_id: string;
	template_id: string;
	label: string;
	field_type: string;
	options: string | null;
	sort_order: number;
	created_at: string;
}

export interface SectionRow {
	id: string;
	org_id: string;
	template_id: string;
	sublocation_id: string | null;
	category_scope: string | null;
	sort_order: number;
	created_at: string;
}

export interface LineRow {
	id: string;
	org_id: string;
	template_id: string;
	section_id: string;
	line_type: string;
	label: string;
	sort_order: number;
	amber_below: number | null;
	red_below: number | null;
	slot_id: string | null;
	sealable_location_id: string | null;
	created_at: string;
}

export interface SlotRow {
	id: string;
	org_id: string;
	location_id: string;
	expected_quantity: number;
	current_item: string | null;
}

export interface ItemRow {
	id: string;
	org_id: string;
	name: string;
	category: string | null;
}

export interface PlaceholderRow {
	id: string;
	org_id: string;
	location_id: string;
	item_id: string;
	expected_quantity: number;
}

// The /checks page is readable by every active member of the org (RLS
// read policy); only active admins can write. Every write goes through
// an admin-gated RPC; the UI hiding of edit controls is convenience.
async function currentMember(ctx: { locals: { token?: string } }) {
	const token = ctx.locals.token;
	if (!token) redirect(302, '/login');
	const userClient = userClientFromToken(token!);
	const { data: meUser } = await userClient.auth.getUser();
	const myUserId = meUser.user?.id;
	const { data: rows } = myUserId
		? await userClient.from('org_members').select('*').eq('user_id', myUserId)
		: { data: undefined };
	const me = (rows?.[0] as OrgMember | undefined) ?? null;
	if (!me) redirect(302, '/login');
	if (!me.active) redirect(302, '/login?deactivated=1');

	const service = getSupabaseService();
	const { data: org } = await service.from('orgs').select('*').eq('id', me.org_id).maybeSingle();
	// RLS: the user's own JWT limits these reads to their org's rows.
	const { data: locations } = await userClient.from('locations').select('*').eq('org_id', me.org_id).order('sort_order');
	const { data: templates } = await userClient.from('check_templates').select('*').eq('org_id', me.org_id).order('name');
	const { data: fields } = await userClient.from('check_template_fields').select('*').eq('org_id', me.org_id).order('sort_order');
	const { data: sections } = await userClient.from('check_template_sections').select('*').eq('org_id', me.org_id).order('sort_order');
	const { data: lines } = await userClient.from('check_template_lines').select('*').eq('org_id', me.org_id).order('sort_order');
	const { data: slots } = await userClient.from('location_slots').select('*').eq('org_id', me.org_id).order('created_at');
	const { data: items } = await userClient.from('items').select('*').eq('org_id', me.org_id).order('name');
	const { data: placeholders } = await userClient.from('location_placeholders').select('*').eq('org_id', me.org_id);
	return {
		me,
		org: (org as Org | null),
		locations: (locations ?? []) as LocationRow[],
		templates: (templates ?? []) as TemplateRow[],
		fields: (fields ?? []) as FieldRow[],
		sections: (sections ?? []) as SectionRow[],
		lines: (lines ?? []) as LineRow[],
		slots: (slots ?? []) as SlotRow[],
		items: (items ?? []) as ItemRow[],
		placeholders: (placeholders ?? []) as PlaceholderRow[]
	};
}

export async function load({ locals }: { locals: { token?: string } }) {
	const { me, org, locations, templates, fields, sections, lines, slots, items, placeholders } = await currentMember({ locals });
	return {
		me,
		org,
		locations,
		templates,
		fields,
		sections,
		lines,
		slots,
		items,
		placeholders,
		isAdmin: me.role === 'admin' && me.active
	};
}

// The acting user must be an active admin to call any write action.
async function currentAdmin(ctx: { locals: { token?: string } }) {
	const { me } = await currentMember({ locals: ctx.locals });
	if (me.role !== 'admin' || !me.active) redirect(303, '/checks');
	return { me };
}

export const actions = {
	// Create a new check template.
	create: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await createCheckTemplate(service, {
			orgId: me.org_id,
			name: String(form.get('name') ?? ''),
			targetLocationId: String(form.get('targetLocationId') ?? ''),
			assignedRole: String(form.get('assignedRole') ?? 'crew'),
			categoryFilter: String(form.get('categoryFilter') ?? '') || null,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	},

	// Update an existing check template.
	update: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await updateCheckTemplate(service, {
			orgId: me.org_id,
			templateId: String(form.get('templateId') ?? ''),
			name: String(form.get('name') ?? ''),
			targetLocationId: String(form.get('targetLocationId') ?? ''),
			assignedRole: String(form.get('assignedRole') ?? 'crew'),
			categoryFilter: String(form.get('categoryFilter') ?? '') || null,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	},

	// Delete a check template (cascade deletes its fields, sections, lines).
	delete: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await deleteCheckTemplate(service, {
			orgId: me.org_id,
			templateId: String(form.get('templateId') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	},

	// Add a crew & shift field to a template.
	addField: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await addTemplateField(service, {
			orgId: me.org_id,
			templateId: String(form.get('templateId') ?? ''),
			label: String(form.get('fieldLabel') ?? ''),
			fieldType: String(form.get('fieldType') ?? 'text'),
			options: String(form.get('fieldOptions') ?? '') || null,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	},

	// Delete a field from a template.
	deleteField: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await deleteTemplateField(service, {
			orgId: me.org_id,
			fieldId: String(form.get('fieldId') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	},

	// Add a section to a template (sublocation or category scope).
	addSection: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const sublocationId = String(form.get('sublocationId') ?? '') || null;
		const categoryScope = String(form.get('categoryScope') ?? '') || null;
		const result = await addTemplateSection(service, {
			orgId: me.org_id,
			templateId: String(form.get('templateId') ?? ''),
			sublocationId,
			categoryScope,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	},

	// Delete a section from a template (cascade deletes its lines).
	deleteSection: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await deleteTemplateSection(service, {
			orgId: me.org_id,
			sectionId: String(form.get('sectionId') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	},

	// Add a line to a section.
	addLine: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const amberStr = String(form.get('amberBelow') ?? '');
		const redStr = String(form.get('redBelow') ?? '');
		const result = await addTemplateLine(service, {
			orgId: me.org_id,
			templateId: String(form.get('templateId') ?? ''),
			sectionId: String(form.get('sectionId') ?? ''),
			lineType: String(form.get('lineType') ?? 'present'),
			label: String(form.get('lineLabel') ?? ''),
			amberBelow: amberStr !== '' ? Number(amberStr) : null,
			redBelow: redStr !== '' ? Number(redStr) : null,
			slotId: String(form.get('slotId') ?? '') || null,
			sealableLocationId: String(form.get('sealableLocationId') ?? '') || null,
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	},

	// Delete a line from a section.
	deleteLine: async ({ request, locals }) => {
		const { me } = await currentAdmin({ locals });
		const form = await request.formData();
		const service = getSupabaseService();
		const result = await deleteTemplateLine(service, {
			orgId: me.org_id,
			lineId: String(form.get('lineId') ?? ''),
			callerId: me.user_id
		});
		if (!result.ok) return fail(400, { flash: { kind: 'error', message: result.error } } as { flash?: Flash });
		redirect(303, '/checks');
	}
};
