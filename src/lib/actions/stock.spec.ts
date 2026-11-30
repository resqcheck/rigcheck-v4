import { describe, it, expect, vi } from 'vitest';
import { addStock, moveStock, removeStock } from '#lib/actions/stock';
import { rpc } from '#lib/db/rpc';

vi.mock('#lib/db/rpc', () => ({
	rpc: {
		addStock: vi.fn(),
		moveStock: vi.fn(),
		removeStock: vi.fn()
	}
}));

function svc() {
	return { rpc: {} } as never;
}

describe('stock actions', () => {
	it('rejects a zero-quantity add before calling the RPC', async () => {
		const res = await addStock(svc(), {
			orgId: 'o',
			itemId: 'i',
			locationId: 'l',
			manufacturer: '',
			distributor: '',
			lot: '',
			expiration: '',
			quantity: 0,
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'Quantity must be at least 1.' });
		expect(rpc.addStock).not.toHaveBeenCalled();
	});

	it('passes trimmed/null lot and expiration to add_stock', async () => {
		vi.mocked(rpc.addStock).mockResolvedValue({ ok: true, movement_id: 'm' });
		const res = await addStock(svc(), {
			orgId: 'o',
			itemId: 'i',
			locationId: 'l',
			manufacturer: 'Smith ',
			distributor: '',
			lot: ' L1 ',
			expiration: '2027-01-01',
			quantity: 30,
			callerId: 'a'
		});
		expect(res.ok).toBe(true);
		expect(rpc.addStock).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ manufacturer: 'Smith', lot: 'L1', expiration: '2027-01-01', quantity: 30 })
		);
	});

	it('passes lot and expiration with a move', async () => {
		vi.mocked(rpc.moveStock).mockResolvedValue({ ok: true });
		await moveStock(svc(), {
			orgId: 'o',
			itemId: 'i',
			fromLocationId: 'a',
			toLocationId: 'b',
			quantity: 2,
			lot: 'L1',
			expiration: '2027-01-01',
			callerId: 'a'
		});
		expect(rpc.moveStock).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ fromLocationId: 'a', toLocationId: 'b', quantity: 2, lot: 'L1', expiration: '2027-01-01' })
		);
	});

	it('rejects a bad remove reason before calling the RPC', async () => {
		const res = await removeStock(svc(), {
			orgId: 'o',
			itemId: 'i',
			locationId: 'l',
			quantity: 2,
			reason: 'lost',
			lot: '',
			expiration: '',
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'Pick a reason for the removal.' });
		expect(rpc.removeStock).not.toHaveBeenCalled();
	});

	it('labels an insufficient_stock refusal', async () => {
		vi.mocked(rpc.removeStock).mockResolvedValue({ ok: false, error: 'insufficient_stock' });
		const res = await removeStock(svc(), {
			orgId: 'o',
			itemId: 'i',
			locationId: 'l',
			quantity: 99,
			reason: 'expired',
			lot: 'L1',
			expiration: '2027-01-01',
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'There is not enough on hand for that quantity.' });
	});
});