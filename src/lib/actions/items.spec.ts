import { describe, it, expect, vi } from 'vitest';
import { addItem, updateItem, deleteItem } from '#lib/actions/items';
import { rpc } from '#lib/db/rpc';

vi.mock('#lib/db/rpc', () => ({
	rpc: {
		addItem: vi.fn(),
		updateItem: vi.fn(),
		deleteItem: vi.fn(),
	}
}));

function svc() {
	return { rpc: {} } as never;
}

describe('items actions', () => {
	it('rejects an empty name before calling the RPC', async () => {
		const res = await addItem(svc(), {
			orgId: 'o',
			name: '  ',
			category: '',
			unit: '',
			tracksLot: false,
			tracksExpiration: false,
			serialized: false,
			serialNumber: '',
			assignedName: '',
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'Item name is required.' });
		expect(rpc.addItem).not.toHaveBeenCalled();
	});

	it('passes a serialized item its serial number and maps the ok result', async () => {
		vi.mocked(rpc.addItem).mockResolvedValue({ ok: true, item_id: 'i1' });
		const res = await addItem(svc(), {
			orgId: 'o',
			name: 'Stair chair 1',
			category: 'equipment',
			unit: '',
			tracksLot: false,
			tracksExpiration: false,
			serialized: true,
			serialNumber: 'SC-1',
			assignedName: 'Stair chair 1',
			callerId: 'a'
		});
		expect(res.ok).toBe(true);
		expect(rpc.addItem).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ name: 'Stair chair 1', serialized: true, serialNumber: 'SC-1' })
		);
	});

	it('labels a duplicate_item refusal', async () => {
		vi.mocked(rpc.addItem).mockResolvedValue({ ok: false, error: 'duplicate_item' });
		const res = await addItem(svc(), {
			orgId: 'o',
			name: 'Epinephrine 1 mg',
			category: '',
			unit: '',
			tracksLot: true,
			tracksExpiration: true,
			serialized: false,
			serialNumber: '',
			assignedName: '',
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'An item with that name is already in the catalog.' });
	});

	it('labels a serial_taken refusal on update', async () => {
		vi.mocked(rpc.updateItem).mockResolvedValue({ ok: false, error: 'serial_taken' });
		const res = await updateItem(svc(), {
			orgId: 'o',
			itemId: 'i',
			tracksLot: false,
			tracksExpiration: false,
			serialized: true,
			serialNumber: 'SN99',
			assignedName: '',
			callerId: 'a'
		});
		expect(res).toEqual({ ok: false, error: 'That serial number is already used by another item.' });
	});

	it('labels a has_stock refusal on delete', async () => {
		vi.mocked(rpc.deleteItem).mockResolvedValue({ ok: false, error: 'has_stock' });
		const res = await deleteItem(svc(), { orgId: 'o', itemId: 'i', callerId: 'a' });
		expect(res).toEqual({ ok: false, error: 'Delete the stock at every location for that item before deleting it.' });
	});
});
