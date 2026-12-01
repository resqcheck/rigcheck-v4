import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('#lib/db/supabase', () => ({
	getSupabaseService: vi.fn(),
	authEmail: (u: string, c: string) => `${u.toLowerCase()}@${c.toLowerCase()}.rigcheck.local`
}));

vi.mock('#lib/db/rpc', () => ({
	rpc: {
		createCheckTemplate: vi.fn(),
		updateCheckTemplate: vi.fn(),
		deleteCheckTemplate: vi.fn(),
		addTemplateField: vi.fn(),
		deleteTemplateField: vi.fn(),
		addTemplateSection: vi.fn(),
		deleteTemplateSection: vi.fn(),
		addTemplateLine: vi.fn(),
		deleteTemplateLine: vi.fn(),
		suggestSectionLines: vi.fn()
	}
}));

import {
	createCheckTemplate,
	addTemplateField,
	addTemplateSection,
	addTemplateLine,
	suggestSectionLines
} from '#lib/actions/checks';
import { rpc } from '#lib/db/rpc';

function mockService() {
	return { from: vi.fn() } as unknown as SupabaseClient;
}

describe('createCheckTemplate (actions)', () => {
	it('rejects an empty name without calling the RPC', async () => {
		const service = mockService();
		const res = await createCheckTemplate(service, {
			orgId: 'o',
			name: '   ',
			targetLocationId: 'loc1',
			assignedRole: 'crew',
			categoryFilter: null,
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Name is required.' });
		expect(rpc.createCheckTemplate).not.toHaveBeenCalled();
	});

	it('rejects an invalid role without calling the RPC', async () => {
		const service = mockService();
		const res = await createCheckTemplate(service, {
			orgId: 'o',
			name: '1A daily',
			targetLocationId: 'loc1',
			assignedRole: 'driver',
			categoryFilter: null,
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Assigned role must be crew or supervisor.' });
		expect(rpc.createCheckTemplate).not.toHaveBeenCalled();
	});

	it('maps a duplicate_name refusal to the user-facing label', async () => {
		const service = mockService();
		vi.mocked(rpc.createCheckTemplate).mockResolvedValue({ ok: false, error: 'duplicate_name' });
		const res = await createCheckTemplate(service, {
			orgId: 'o',
			name: '1A daily',
			targetLocationId: 'loc1',
			assignedRole: 'crew',
			categoryFilter: null,
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'A check template with that name already exists in this agency.' });
	});

	it('passes a category filter through for a partial check', async () => {
		const service = mockService();
		vi.mocked(rpc.createCheckTemplate).mockResolvedValue({ ok: true, template_id: 't1' });
		const res = await createCheckTemplate(service, {
			orgId: 'o',
			name: 'Repo partial',
			targetLocationId: 'loc1',
			assignedRole: 'supervisor',
			categoryFilter: 'IV and medication administration',
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(rpc.createCheckTemplate).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				categoryFilter: 'IV and medication administration',
				assignedRole: 'supervisor'
			})
		);
	});
});

describe('addTemplateField (actions)', () => {
	it('rejects a pick_list field with no options without calling the RPC', async () => {
		const service = mockService();
		const res = await addTemplateField(service, {
			orgId: 'o',
			templateId: 't',
			label: 'Physical truck',
			fieldType: 'pick_list',
			options: '   ',
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Pick-list fields need at least one option.' });
		expect(rpc.addTemplateField).not.toHaveBeenCalled();
	});

	it('passes a valid text field through', async () => {
		const service = mockService();
		vi.mocked(rpc.addTemplateField).mockResolvedValue({ ok: true, field_id: 'f1' });
		const res = await addTemplateField(service, {
			orgId: 'o',
			templateId: 't',
			label: 'Crew',
			fieldType: 'text',
			options: null,
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(rpc.addTemplateField).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ label: 'Crew', fieldType: 'text' })
		);
	});
});

describe('addTemplateSection (actions)', () => {
	it('rejects when neither sublocation nor category scope is given', async () => {
		const service = mockService();
		const res = await addTemplateSection(service, {
			orgId: 'o',
			templateId: 't',
			sublocationId: null,
			categoryScope: null,
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Pick a sublocation or a category scope.' });
		expect(rpc.addTemplateSection).not.toHaveBeenCalled();
	});

	it('rejects when both a sublocation and a category scope are given', async () => {
		const service = mockService();
		const res = await addTemplateSection(service, {
			orgId: 'o',
			templateId: 't',
			sublocationId: 'loc1',
			categoryScope: 'IV meds',
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Pick either a sublocation or a category scope, not both.' });
		expect(rpc.addTemplateSection).not.toHaveBeenCalled();
	});

	it('maps a not_in_target refusal to the user-facing label', async () => {
		const service = mockService();
		vi.mocked(rpc.addTemplateSection).mockResolvedValue({ ok: false, error: 'not_in_target' });
		const res = await addTemplateSection(service, {
			orgId: 'o',
			templateId: 't',
			sublocationId: 'loc2',
			categoryScope: null,
			callerId: 'admin'
		});
		expect(res).toEqual({
			ok: false,
			error: 'That sublocation is not inside the template\'s target location.'
		});
	});
});

describe('addTemplateLine (actions)', () => {
	it('rejects a number line missing its thresholds without calling the RPC', async () => {
		const service = mockService();
		const res = await addTemplateLine(service, {
			orgId: 'o',
			templateId: 't',
			sectionId: 's',
			lineType: 'number',
			label: 'O2 psi',
			amberBelow: null,
			redBelow: 1000,
			slotId: null,
			sealableLocationId: null,
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Number lines need both an amber and a red threshold.' });
		expect(rpc.addTemplateLine).not.toHaveBeenCalled();
	});

	it('rejects a seal line without a sealable sublocation', async () => {
		const service = mockService();
		const res = await addTemplateLine(service, {
			orgId: 'o',
			templateId: 't',
			sectionId: 's',
			lineType: 'seal',
			label: 'Cabinet 2',
			amberBelow: null,
			redBelow: null,
			slotId: null,
			sealableLocationId: null,
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Seal lines need a sealable sublocation.' });
		expect(rpc.addTemplateLine).not.toHaveBeenCalled();
	});

	it('maps a bad_thresholds refusal to the user-facing label', async () => {
		const service = mockService();
		vi.mocked(rpc.addTemplateLine).mockResolvedValue({ ok: false, error: 'bad_thresholds' });
		const res = await addTemplateLine(service, {
			orgId: 'o',
			templateId: 't',
			sectionId: 's',
			lineType: 'number',
			label: 'O2 psi',
			amberBelow: 1000,
			redBelow: 1250,
			slotId: null,
			sealableLocationId: null,
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'The amber threshold must be above the red threshold.' });
	});
});

describe('suggestSectionLines (actions)', () => {
	it('returns the read-only suggestions without any caller gate', async () => {
		const service = mockService();
		vi.mocked(rpc.suggestSectionLines).mockResolvedValue({
			ok: true,
			placeholders: [{ label: 'NRB' }],
			slots: [{ label: 'Scoop or Reeves' }],
			seals: [{ label: 'Med cabinet' }]
		});
		const res = await suggestSectionLines(service, { orgId: 'o', templateId: 't', sectionId: 's' });
		expect(res.ok).toBe(true);
		expect(rpc.suggestSectionLines).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ orgId: 'o', templateId: 't', sectionId: 's' })
		);
	});
});
