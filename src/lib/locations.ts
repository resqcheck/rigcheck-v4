// One flat row from the locations table, as loaded by the page.
export interface LocationRow {
	id: string;
	org_id: string;
	parent_id: string | null;
	name: string;
	type: string;
	sort_order: number;
	created_at: string;
	sealable?: boolean;
}

// A node in the nested tree returned to the page. Children are
// sorted by (sort_order, name) and the top level is too.
export interface LocationNode {
	id: string;
	name: string;
	type: string;
	sort_order: number;
	parent_id: string | null;
	sealable?: boolean;
	children: LocationNode[];
}

// Flatten a list of location rows into a nested tree. Rows whose
// parent is missing from the list (a top-level whose parent was
// deleted, or a cross-org row) are promoted to the top level.
// Deterministic order: children sort by sort_order then name.
export function buildLocationTree(rows: LocationRow[]): LocationNode[] {
	const byParent = new Map<string, LocationRow[]>();
	const roots: LocationRow[] = [];
	const ids = new Set(rows.map((r) => r.id));

	for (const row of rows) {
		if (row.parent_id && ids.has(row.parent_id)) {
			const list = byParent.get(row.parent_id) ?? [];
			list.push(row);
			byParent.set(row.parent_id, list);
		} else {
			roots.push(row);
		}
	}

	const sortRows = (list: LocationRow[]): LocationRow[] =>
		[...list].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

	const build = (list: LocationRow[]): LocationNode[] =>
		sortRows(list).map((row) => ({
			id: row.id,
			name: row.name,
			type: row.type,
			sort_order: row.sort_order,
			parent_id: row.parent_id,
			sealable: row.sealable,
			children: build(byParent.get(row.id) ?? [])
		}));

	return build(roots);
}
