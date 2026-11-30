import { describe, it, expect, vi } from 'vitest';
import { addPlaceholder, addSlot, setSlotItem, deleteSlot } from './placeholders';

type MockClient = {
	rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
};

function makeClient(rows: unknown[] = [], error?: unknown): MockClient {
	return {
		rpc: vi.fn().mockResolvedValue(error ? { data: null, error } : { data: rows, error: null })
	};
}

describe('placeholders actions', () => {
	it('addPlaceholder validates quantity before the rpc', async () => {
		const c = makeClient();
		const res = await addPlaceholder(c as never, {
			orgId: 'o',
			locationId: 'l',
			itemId: 'i',
			quantity: 0,
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'Expected quantity must be at least 1.' });
		expect(c.rpc).not.toHaveBeenCalled();
	});

	it('addPlaceholder maps bad_quantity from the rpc', async () => {
		const c = makeClient([{ ok: false, error: 'bad_quantity' }]);
		const res = await addPlaceholder(c as never, {
			orgId: 'o',
			locationId: 'l',
			itemId: 'i',
			quantity: 4,
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'Expected quantity must be at least 1.' });
	});

	it('addSlot requires at least one allowed item', async () => {
		const c = makeClient();
		const res = await addSlot(c as never, {
			orgId: 'o',
			locationId: 'l',
			quantity: 1,
			allowedItemIds: [],
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'Pick at least one allowed item for the slot.' });
		expect(c.rpc).not.toHaveBeenCalled();
	});

	it('setSlotItem maps item_not_allowed', async () => {
		const c = makeClient([{ ok: false, error: 'item_not_allowed' }]);
		const res = await setSlotItem(c as never, {
			orgId: 'o',
			slotId: 's',
			currentItem: 'i9',
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'That item is not in the slot allowed list.' });
	});

	it('deleteSlot succeeds on ok', async () => {
		const c = makeClient([{ ok: true }]);
		const res = await deleteSlot(c as never, { orgId: 'o', slotId: 's', callerId: 'a' });
		expect(res.ok).toBe(true);
	});
});
