import { describe, it, expect } from 'vitest';
import { buildLocationTree, type LocationRow } from '#lib/locations';

function row(partial: Partial<LocationRow> & { id: string; name: string }): LocationRow {
	return {
		org_id: 'org1',
		parent_id: null,
		type: 'building',
		sort_order: 0,
		created_at: '2026-01-01T00:00:00Z',
		...partial
	};
}

describe('buildLocationTree', () => {
	it('returns an empty array for no rows', () => {
		expect(buildLocationTree([])).toEqual([]);
	});

	it('groups children under their parent', () => {
		const rows = [
			row({ id: 'a', name: 'Headquarters', type: 'building' }),
			row({ id: 'b', name: 'Repository', type: 'repository', parent_id: 'a' }),
			row({ id: 'c', name: 'Cabinet', type: 'cabinet', parent_id: 'b' })
		];
		const tree = buildLocationTree(rows);
		expect(tree).toHaveLength(1);
		expect(tree[0].id).toBe('a');
		expect(tree[0].children.map((n) => n.id)).toEqual(['b']);
		expect(tree[0].children[0].children.map((n) => n.id)).toEqual(['c']);
	});

	it('sorts siblings by sort_order then name', () => {
		const rows = [
			row({ id: 'z', name: 'Zed', sort_order: 1 }),
			row({ id: 'a', name: 'Alpha', sort_order: 1 }),
			row({ id: 'm', name: 'Mid', sort_order: 0 })
		];
		const tree = buildLocationTree(rows);
		expect(tree.map((n) => n.name)).toEqual(['Mid', 'Alpha', 'Zed']);
	});

	it('promotes a row to the top level when its parent is missing', () => {
		const rows = [
			row({ id: 'orphan', name: 'Orphan', parent_id: 'ghost' }),
			row({ id: 'root', name: 'Root' })
		];
		const tree = buildLocationTree(rows);
		expect(tree.map((n) => n.id)).toEqual(['orphan', 'root']);
	});
});
