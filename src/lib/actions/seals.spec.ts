import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('#lib/db/supabase', () => ({
	getSupabaseService: vi.fn(),
	authEmail: (u: string, c: string) => `${u.toLowerCase()}@${c.toLowerCase()}.rigcheck.local`
}));

vi.mock('#lib/db/rpc', () => ({
	rpc: {
		sealLocation: vi.fn(),
		breakSeal: vi.fn(),
		setSealable: vi.fn()
	}
}));

import { sealLocation, breakSeal, setSealable } from '#lib/actions/seals';
import { rpc } from '#lib/db/rpc';

function mockService() {
	return {
		from: vi.fn()
	} as unknown as SupabaseClient;
}

describe('sealLocation (actions)', () => {
	it('trims the seal number before passing it to the RPC', async () => {
		const service = mockService();
		vi.mocked(rpc.sealLocation).mockResolvedValue({ ok: true });
		const res = await sealLocation(service, {
			orgId: 'o',
			locationId: 'loc1',
			sealNumber: '  5789  ',
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(rpc.sealLocation).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				orgId: 'o',
				locationId: 'loc1',
				sealNumber: '5789',
				callerId: 'admin'
			})
		);
	});

	it('rejects an empty seal number without calling the RPC', async () => {
		const service = mockService();
		const res = await sealLocation(service, {
			orgId: 'o',
			locationId: 'loc1',
			sealNumber: '   ',
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Seal number is required.' });
		expect(rpc.sealLocation).not.toHaveBeenCalled();
	});

	it('maps a not_sealable refusal to the user-facing label', async () => {
		const service = mockService();
		vi.mocked(rpc.sealLocation).mockResolvedValue({ ok: false, error: 'not_sealable' });
		const res = await sealLocation(service, {
			orgId: 'o',
			locationId: 'loc1',
			sealNumber: '5789',
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'That location is not marked as sealable.' });
	});
});

describe('breakSeal (actions)', () => {
	it('rejects an empty reason without calling the RPC', async () => {
		const service = mockService();
		const res = await breakSeal(service, {
			orgId: 'o',
			locationId: 'loc1',
			reason: '   ',
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'Reason is required.' });
		expect(rpc.breakSeal).not.toHaveBeenCalled();
	});

	it('maps a no_current_seal refusal to the user-facing label', async () => {
		const service = mockService();
		vi.mocked(rpc.breakSeal).mockResolvedValue({ ok: false, error: 'no_current_seal' });
		const res = await breakSeal(service, {
			orgId: 'o',
			locationId: 'loc1',
			reason: 'opened on a call',
			callerId: 'admin'
		});
		expect(res).toEqual({ ok: false, error: 'That location has no current seal to break.' });
	});
});

describe('setSealable (actions)', () => {
	it('passes the flag through to the RPC', async () => {
		const service = mockService();
		vi.mocked(rpc.setSealable).mockResolvedValue({ ok: true });
		const res = await setSealable(service, {
			orgId: 'o',
			locationId: 'loc1',
			sealable: true,
			callerId: 'admin'
		});
		expect(res.ok).toBe(true);
		expect(rpc.setSealable).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				orgId: 'o',
				locationId: 'loc1',
				sealable: true,
				callerId: 'admin'
			})
		);
	});
});
