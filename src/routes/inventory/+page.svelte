<script lang="ts">
	import type { PageProps, ActionData } from './$types';
	import type { InventoryRow, MovementRow } from './+page.server';
	import { buildLocationTree, type LocationRow } from '#lib/locations';

	let { data, form }: PageProps = $props();

	type Flash = { kind: 'ok' | 'error'; message: string };
	const flash = $derived(
		((form as ActionData | null)?.flash as Flash | null | undefined) ?? null
	);
	const inventory = $derived((data.inventory as InventoryRow[] | undefined) ?? []);
	const locations = $derived((data.locations as LocationRow[] | undefined) ?? []);
	const org = $derived((data.org as { id: string; name: string; code: string } | null | undefined) ?? null);
	const isAdmin = $derived(Boolean(data.isAdmin));
	const removeReasons = $derived(
		(Array.from((data.removeReasons as readonly string[] | undefined) ?? ['expired', 'used', 'damaged', 'other']) as string[])
	);

	// ---- Filters (client-side; the row set is the org's inventory) ----
	let locFilter = $state('');
	let itemFilter = $state('');

	// The location filter includes everything beneath the chosen node:
	// match on the node itself or any node whose path starts with the
	// chosen node's full path.
	const filteredRows = $derived(
		inventory.filter((r) => {
			const okLoc =
				locFilter === ''
					? true
					: r.location_id === locFilter ||
					(r.location_path || '').split(' / ').includes(locationNameForId(locFilter));
			const okItem =
				itemFilter === ''
				? true
				: (r.item_name ?? '').toLowerCase().includes(itemFilter.toLowerCase());
			return okLoc && okItem;
		})
	);

	// "Everything beneath": when the filter points at a parent node, the
	// child's location_path contains the parent's full path.
	function locationNameForId(id: string): string {
		const row = locations.find((l) => l.id === id);
		if (!row) return '';
		// Reconstruct the full path from the flat rows.
		const byId = new Map(locations.map((l) => [l.id, l]));
		const parts: string[] = [];
		let cur: LocationRow | undefined = row;
		while (cur) {
			parts.unshift(cur.name);
			cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
			if (parts.length > 50) break; // depth guard
		}
		return parts.join(' / ');
	}

	// ---- Movement history: expanded per stock row, loaded lazily ----
	let expanded = $state<Set<string>>(new Set());
	let movements = $state<Record<string, MovementRow[]>>({});
	let loading = $state<Record<string, boolean>>({});

	function toggleHistory(stockId: string, itemRow: InventoryRow) {
		if (expanded.has(stockId)) {
			const next = new Set(expanded);
			next.delete(stockId);
			expanded = next;
			return;
		}
		expanded = new Set([...expanded, stockId]);
		if (movements[stockId] === undefined && !loading[stockId]) {
			loading[stockId] = true;
			fetch(`/inventory/${stockId}.json`)
				.then(async (r) => {
					const body = (await r.json()) as { data: MovementRow[] };
					movements[stockId] = body.data ?? [];
					loading[stockId] = false;
				})
				.catch(() => {
					movements[stockId] = [];
					loading[stockId] = false;
				});
		}
	}

	// ---- Colors: expired red, 30 days or less amber ----
	function expiryClass(row: InventoryRow): string {
		if (row.days_until_expiration === null) return '';
		if (row.days_until_expiration < 0) return 'text-red-700 font-semibold';
		if (row.days_until_expiration <= 30) return 'text-amber-700 font-semibold';
		return '';
	}

	function expiryLabel(row: InventoryRow): string {
		if (row.days_until_expiration === null) return '—';
		const d = row.days_until_expiration;
		if (d < 0) return `${Math.abs(d)}d expired`;
		if (d === 0) return 'expires today';
		return `${d}d`;
	}

	function rowClass(row: InventoryRow): string {
		if (row.days_until_expiration !== null && row.days_until_expiration < 0)
			return 'bg-red-50';
		if (row.days_until_expiration !== null && row.days_until_expiration <= 30)
			return 'bg-amber-50';
		return '';
	}

	// Parent location options for the location filter (the whole tree,
	// indented to show nesting; picking any node includes everything
	// beneath it).
	const locationOptions = $derived(buildLocationTree(locations));
	function flatten(nodes: typeof locationOptions, depth = 0): { label: string; value: string }[] {
		const out: { label: string; value: string }[] = [];
		for (const n of nodes) {
			out.push({ label: `${'  '.repeat(depth)}${n.name}`, value: n.id });
			out.push(...flatten(n.children, depth + 1));
		}
		return out;
	}
	const flatLocationOptions = $derived(flatten(locationOptions));

	// Distinct item names for the item filter.
	const itemNames = $derived([...new Set(inventory.map((r) => r.item_name).filter(Boolean))]);

	// ---- Admin stock forms ----
	// The add-stock item dropdown lists every item in the catalog (not
	// just items that already have stock rows), so a new item can
	// receive its first stock without a circular dependency.
	const catalogItems = $derived((data.items as { id: string; name: string }[] | undefined) ?? []);

	// ---- Slice 04: placeholders + slots ----
	const placeholders = $derived((data.placeholders as import('./+page.server').PlaceholderRow[] | undefined) ?? []);
	const slots = $derived((data.slots as import('./+page.server').SlotRow[] | undefined) ?? []);
	const slotAllowedItems = $derived((data.slotAllowedItems as import('./+page.server').SlotAllowedItem[] | undefined) ?? []);

	// Item id -> name map for display.
	const itemNameMap = $derived(new Map(catalogItems.map((it) => [it.id, it.name])));

	function phItemName(id: string): string {
		return itemNameMap.get(id) ?? '(unknown item)';
	}

	// Per-location placeholder rows (filtered by the active location filter).
	const filteredPlaceholders = $derived(
		placeholders.filter((p) => {
			if (locFilter === '') return true;
			return p.location_id === locFilter || locationNameForId(p.location_id).split(' / ').includes(locationNameForId(locFilter));
		})
	);

	const filteredSlots = $derived(
		slots.filter((s) => {
			if (locFilter === '') return true;
			return s.location_id === locFilter || locationNameForId(s.location_id).split(' / ').includes(locationNameForId(locFilter));
		})
	);

	function slotAllowedNames(slotId: string): string[] {
		return slotAllowedItems.filter((a) => a.slot_id === slotId).map((a) => phItemName(a.item_id));
	}

	function slotCurrentName(slotId: string, currentItem: string | null): string {
		if (!currentItem) return '— (empty)';
		return phItemName(currentItem);
	}

	function locationName(id: string): string {
		const locRow = locations.find((l) => l.id === id);
		if (!locRow) return id;
		const byId = new Map(locations.map((l) => [l.id, l]));
		const parts: string[] = [];
		let cur: LocationRow | undefined = locRow;
		while (cur) {
			parts.unshift(cur.name);
			cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
			if (parts.length > 50) break;
		}
		return parts.join(' / ');
	}
</script>

<div class="mx-auto mt-10 max-w-5xl px-4">
	<div class="flex items-baseline justify-between">
		<h1 class="text-2xl font-semibold">Inventory</h1>
		<span class="text-sm text-zinc-500">{org?.name}</span>
	</div>

	{#if flash}
		<div class="mt-4 rounded border p-3 text-sm {flash.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}">
			{flash.message}
		</div>
	{/if}

	<!-- Filters -->
	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<div class="flex flex-wrap items-end gap-4 text-sm">
			<label class="block">
				<span class="text-zinc-600">Location (includes beneath)</span>
				<select
					name="locationFilter"
					bind:value={locFilter}
					class="mt-1 rounded border border-zinc-300 px-2 py-1"
					data-testid="filter-location"
				>
					<option value="">All locations</option>
					{#each flatLocationOptions as o (o.value)}
						<option value={o.value}>{o.label}</option>
					{/each}
				</select>
			</label>
			<label class="block">
				<span class="text-zinc-600">Item</span>
				<select
					name="itemFilter"
					bind:value={itemFilter}
					class="mt-1 rounded border border-zinc-300 px-2 py-1"
					data-testid="filter-item"
				>
					<option value="">All items</option>
					{#each itemNames as n (n)}
						<option value={n}>{n}</option>
					{/each}
				</select>
			</label>
		</div>
	</section>

	<!-- Stock table -->
	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<h2 class="text-lg font-medium">Stock</h2>
		{#if filteredRows.length === 0}
			<p class="mt-3 text-sm text-zinc-500">No stock rows yet.</p>
		{:else}
			<table class="mt-4 w-full text-sm" data-testid="inventory-table">
				<thead>
					<tr class="border-b border-zinc-200 text-left text-zinc-500">
						<th class="py-2">Item</th>
						<th class="py-2">Location</th>
						<th class="py-2">Lot</th>
						<th class="py-2">Expiration</th>
						<th class="py-2">Days</th>
						<th class="py-2 text-right">Qty</th>
					</tr>
				</thead>
				<tbody>
					{#each filteredRows as row (row.stock_id)}
						<tr class="border-b border-zinc-100 {rowClass(row)}" data-testid="inv-row-{row.stock_id}">
							<td class="py-3">
								<div class="font-medium">{row.item_name}</div>
								<div class="text-xs text-zinc-500">
									{row.manufacturer ?? ''}
									{row.serialized ? ` · S/N ${row.serial_number}` : ''}
								</div>
							</td>
							<td class="py-3">{row.location_path}</td>
							<td class="py-3">{row.lot ?? '—'}</td>
							<td class="py-3 {expiryClass(row)}">{row.expiration ?? '—'}</td>
							<td class="py-3 {expiryClass(row)}" data-testid="inv-days-{row.stock_id}">{expiryLabel(row)}</td>
							<td class="py-3 text-right font-medium">{row.quantity}</td>
					</tr>
						<!-- Movement history + admin actions for this stock row -->
						<tr class="bg-zinc-50/40">
							<td class="px-3 py-1 text-xs text-zinc-500" colspan="6">
								<button
									type="button"
									class="text-blue-600 hover:underline"
									onclick={() => toggleHistory(row.stock_id, row)}
									data-testid="inv-history-{row.stock_id}"
								>
									{#if expanded.has(row.stock_id)}Hide movement history{:else}Show movement history{/if}
								</button>
								{#if isAdmin}
									<span class="ml-4 inline-flex flex-wrap gap-4" data-testid="inv-actions-{row.stock_id}">
										<form method="POST" action="?/move" class="inline-flex items-center gap-1">
											<input type="hidden" name="itemId" value={row.item_id} />
											<input type="hidden" name="fromLocationId" value={row.location_id} />
											<input type="hidden" name="lot" value={row.lot ?? ''} />
											<input type="hidden" name="expiration" value={row.expiration ?? ''} />
											<span class="text-zinc-500">Move</span>
											<select name="toLocationId" class="rounded border border-zinc-300 px-1 py-0.5 text-xs" data-testid="inv-move-to-{row.stock_id}">
												{#each flatLocationOptions as o (o.value)}
													{#if o.value !== row.location_id}
														<option value={o.value}>{o.label}</option>
													{/if}
												{/each}
											</select>
											<input type="number" name="quantity" min="1" value="1" class="w-12 rounded border border-zinc-300 px-1 py-0.5 text-xs" data-testid="inv-move-qty-{row.stock_id}" />
											<button type="submit" class="rounded bg-zinc-800 px-2 py-0.5 text-xs text-white">Move</button>
										</form>
										<form method="POST" action="?/remove" class="inline-flex items-center gap-1">
											<input type="hidden" name="itemId" value={row.item_id} />
											<input type="hidden" name="locationId" value={row.location_id} />
											<input type="hidden" name="lot" value={row.lot ?? ''} />
											<input type="hidden" name="expiration" value={row.expiration ?? ''} />
											<span class="text-zinc-500">Remove</span>
											<select name="reason" class="rounded border border-zinc-300 px-1 py-0.5 text-xs" data-testid="inv-remove-reason-{row.stock_id}">
											{#each removeReasons as r (r)}
												<option value={r}>{r}</option>
											{/each}
											</select>
											<input type="number" name="quantity" min="1" value="1" class="w-12 rounded border border-zinc-300 px-1 py-0.5 text-xs" data-testid="inv-remove-qty-{row.stock_id}" />
											<button type="submit" class="rounded bg-red-600 px-2 py-0.5 text-xs text-white">Remove</button>
										</form>
									</span>
								{/if}
							</td>
						</tr>
						{#if expanded.has(row.stock_id)}
							<tr class="bg-zinc-50">
								<td class="px-6 py-2" colspan="6" data-testid="inv-history-panel-{row.stock_id}">
									{#if loading[row.stock_id]}
										<div class="text-xs text-zinc-500">Loading history…</div>
									{:else}
										{#if (movements[row.stock_id] ?? []).length === 0}
											<div class="text-xs text-zinc-500">No movements recorded yet.</div>
										{:else}
											<ul class="space-y-1 text-xs text-zinc-600">
											{#each movements[row.stock_id] ?? [] as m (m.id)}
												<li>
													<strong>{m.type}</strong>
													 ×{m.quantity}
													{#if m.reason !== null && m.reason !== ''}
													 ({m.reason})
												{/if}
													· {new Date(m.created_at).toLocaleString()}
												</li>
											{/each}
										</ul>
										{/if}
									{/if}
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		{/if}
	</section>

	<!-- Add stock (admin) -->
	{#if isAdmin}
		<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
			<h2 class="text-lg font-medium">Add stock</h2>
			<form method="POST" action="?/add" class="mt-4 grid grid-cols-3 gap-4 text-sm" data-testid="add-stock-form">
				<label class="block">
					<span class="text-zinc-600">Item</span>
				<select name="itemId" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="add-item">
					<option value="">— pick an item —</option>
						{#each catalogItems as it (it.id)}
							<option value={it.id}>{it.name}</option>
					{/each}
				</select>
				</label>
				<label class="block">
					<span class="text-zinc-600">Location</span>
				<select name="locationId" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="add-location">
					<option value="">— pick a location —</option>
					{#each flatLocationOptions as o (o.value)}
						<option value={o.value}>{o.label}</option>
					{/each}
				</select>
				</label>
				<label class="block">
					<span class="text-zinc-600">Quantity</span>
				<input type="number" name="quantity" min="1" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="add-qty" />
			</label>
				<label class="block">
					<span class="text-zinc-600">Manufacturer</span>
				<input name="manufacturer" class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" />
			</label>
				<label class="block">
					<span class="text-zinc-600">Distributor</span>
				<input name="distributor" class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" />
			</label>
				<label class="block">
					<span class="text-zinc-600">Lot</span>
				<input name="lot" class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="add-lot" />
			</label>
				<label class="block">
					<span class="text-zinc-600">Expiration</span>
				<input type="date" name="expiration" class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="add-expiration" />
			</label>
				<div class="col-span-3">
					<button type="submit" class="rounded bg-zinc-900 px-4 py-2 font-medium text-white">Add stock</button>
				</div>
			</form>
		</section>
	{/if}

	<!-- Placeholders + slots (slice 04) -->
	{#if filteredPlaceholders.length > 0 || filteredSlots.length > 0}
		<section class="mt-6 rounded-lg border border-blue-100 bg-blue-50/40 p-5" data-testid="expected-section">
			<h2 class="text-lg font-medium">Expected at this location</h2>
			<p class="mt-1 text-xs text-blue-600">Placeholders and slots are not tracked stock. Nothing deducts.</p>
			{#if filteredPlaceholders.length > 0}
				<h3 class="mt-4 text-sm font-semibold text-blue-800">Placeholders</h3>
				<table class="mt-2 w-full text-sm" data-testid="placeholder-table">
					<thead>
						<tr class="border-b border-blue-200 text-left text-blue-700">
							<th class="py-1.5">Item</th>
							<th class="py-1.5">Location</th>
							<th class="py-1.5 text-right">Expected</th>
							{#if isAdmin}<th class="py-1.5 text-right">Actions</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each filteredPlaceholders as p (p.id)}
							<tr class="border-b border-blue-100" data-testid="ph-row-{p.id}">
								<td class="py-2">
									<span class="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-800">expected</span>
									<span class="ml-2">{phItemName(p.item_id)}</span>
								</td>
								<td class="py-2">{locationName(p.location_id)}</td>
								<td class="py-2 text-right font-medium">{p.expected_quantity}</td>
								{#if isAdmin}
									<td class="py-2 text-right">
										<form method="POST" action="?/deletePlaceholder" class="inline" data-testid="ph-delete-{p.id}">
											<input type="hidden" name="placeholderId" value={p.id} />
											<button type="submit" class="text-red-600 hover:underline">Delete</button>
										</form>
									</td>
							{/if}
						</tr>
					{/each}
					</tbody>
				</table>
			{/if}
			{#if filteredSlots.length > 0}
				<h3 class="mt-4 text-sm font-semibold text-blue-800">Either-or slots</h3>
				<table class="mt-2 w-full text-sm" data-testid="slot-table">
					<thead>
						<tr class="border-b border-blue-200 text-left text-blue-700">
							<th class="py-1.5">Allowed items</th>
							<th class="py-1.5">Currently</th>
							<th class="py-1.5">Location</th>
							<th class="py-1.5 text-right">Expected</th>
							{#if isAdmin}<th class="py-1.5 text-right">Actions</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each filteredSlots as s (s.id)}
							<tr class="border-b border-blue-100" data-testid="slot-row-{s.id}">
								<td class="py-2">
									<span class="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-800">expected</span>
									<span class="ml-2">{slotAllowedNames(s.id).join(' or ')}</span>
								</td>
								<td class="py-2" data-testid="slot-current-{s.id}">{slotCurrentName(s.id, s.current_item)}</td>
								<td class="py-2">{locationName(s.location_id)}</td>
								<td class="py-2 text-right font-medium">{s.expected_quantity}</td>
								{#if isAdmin}
									<td class="py-2 text-right">
										<form method="POST" action="?/setSlotItem" class="inline-flex items-center gap-1">
											<input type="hidden" name="slotId" value={s.id} />
											<select name="currentItem" class="rounded border border-zinc-300 px-1 py-0.5 text-xs" data-testid="slot-set-current-{s.id}">
												<option value="">— empty —</option>
												{#each slotAllowedItems.filter((a) => a.slot_id === s.id) as a (a.item_id)}
													<option value={a.item_id} selected={s.current_item === a.item_id}>{phItemName(a.item_id)}</option>
												{/each}
											</select>
											<button type="submit" class="rounded bg-blue-600 px-2 py-0.5 text-xs text-white">Set</button>
										</form>
										<form method="POST" action="?/deleteSlot" class="ml-3 inline" data-testid="slot-delete-{s.id}">
											<input type="hidden" name="slotId" value={s.id} />
											<button type="submit" class="text-red-600 hover:underline">Delete</button>
										</form>
								</td>
						{/if}
						</tr>
					{/each}
					</tbody>
				</table>
			{/if}
		</section>
	{/if}

	<!-- Add placeholder + slot (admin) -->
	{#if isAdmin}
		<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
			<h2 class="text-lg font-medium">Add placeholder or slot</h2>
			<div class="mt-4 grid grid-cols-2 gap-6 text-sm">
				<form method="POST" action="?/addPlaceholder" class="rounded border border-zinc-200 p-4" data-testid="add-placeholder-form">
					<h3 class="font-medium">Placeholder</h3>
					<label class="mt-2 block">
						<span class="text-zinc-600">Item</span>
						<select name="itemId" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="ph-add-item">
							<option value="">— pick an item —</option>
							{#each catalogItems as it (it.id)}
								<option value={it.id}>{it.name}</option>
							{/each}
						</select>
					</label>
					<label class="mt-2 block">
						<span class="text-zinc-600">Location</span>
						<select name="locationId" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="ph-add-location">
							<option value="">— pick a location —</option>
							{#each flatLocationOptions as o (o.value)}
								<option value={o.value}>{o.label}</option>
							{/each}
						</select>
					</label>
					<label class="mt-2 block">
						<span class="text-zinc-600">Expected quantity</span>
						<input type="number" name="quantity" min="1" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="ph-add-qty" />
					</label>
					<button type="submit" class="mt-3 rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white">Add placeholder</button>
				</form>
				<form method="POST" action="?/addSlot" class="rounded border border-zinc-200 p-4" data-testid="add-slot-form">
					<h3 class="font-medium">Either-or slot</h3>
					<label class="mt-2 block">
						<span class="text-zinc-600">Location</span>
						<select name="locationId" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="slot-add-location">
							<option value="">— pick a location —</option>
							{#each flatLocationOptions as o (o.value)}
								<option value={o.value}>{o.label}</option>
							{/each}
						</select>
					</label>
					<label class="mt-2 block">
						<span class="text-zinc-600">Expected quantity</span>
						<input type="number" name="quantity" min="1" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="slot-add-qty" />
					</label>
					<label class="mt-2 block">
						<span class="text-zinc-600">Allowed items (pick one or more)</span>
						<div class="mt-1 max-h-32 overflow-y-auto rounded border border-zinc-300 p-2" data-testid="slot-add-allowed">
							{#each catalogItems as it (it.id)}
								<label class="flex items-center gap-1.5 py-0.5">
									<input type="checkbox" name="allowedItemIds" value={it.id} class="h-3.5 w-3.5" />
									{it.name}
								</label>
							{/each}
						</div>
					</label>
					<button type="submit" class="mt-3 rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white">Add slot</button>
				</form>
			</div>
		</section>
	{/if}

	<!-- Placeholders + slots (slice 04) -->
	{#if filteredPlaceholders.length > 0 || filteredSlots.length > 0}
		<section class="mt-6 rounded-lg border border-blue-100 bg-blue-50/40 p-5" data-testid="expected-section">
			<h2 class="text-lg font-medium">Expected at this location</h2>
			<p class="mt-1 text-xs text-blue-600">Placeholders and slots are not tracked stock. Nothing deducts.</p>
			{#if filteredPlaceholders.length > 0}
				<h3 class="mt-4 text-sm font-semibold text-blue-800">Placeholders</h3>
				<table class="mt-2 w-full text-sm" data-testid="placeholder-table">
					<thead>
						<tr class="border-b border-blue-200 text-left text-blue-700">
							<th class="py-1.5">Item</th>
							<th class="py-1.5">Location</th>
							<th class="py-1.5 text-right">Expected</th>
							{#if isAdmin}<th class="py-1.5 text-right">Actions</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each filteredPlaceholders as p (p.id)}
							<tr class="border-b border-blue-100" data-testid="ph-row-{p.id}">
								<td class="py-2">
									<span class="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-800">expected</span>
									<span class="ml-2">{phItemName(p.item_id)}</span>
								</td>
								<td class="py-2">{locationName(p.location_id)}</td>
								<td class="py-2 text-right font-medium">{p.expected_quantity}</td>
								{#if isAdmin}
									<td class="py-2 text-right">
										<form method="POST" action="?/deletePlaceholder" class="inline" data-testid="ph-delete-{p.id}">
											<input type="hidden" name="placeholderId" value={p.id} />
											<button type="submit" class="text-red-600 hover:underline">Delete</button>
										</form>
									</td>
							{/if}
						</tr>
					{/each}
					</tbody>
				</table>
			{/if}
			{#if filteredSlots.length > 0}
				<h3 class="mt-4 text-sm font-semibold text-blue-800">Either-or slots</h3>
				<table class="mt-2 w-full text-sm" data-testid="slot-table">
					<thead>
						<tr class="border-b border-blue-200 text-left text-blue-700">
							<th class="py-1.5">Allowed items</th>
							<th class="py-1.5">Currently</th>
							<th class="py-1.5">Location</th>
							<th class="py-1.5 text-right">Expected</th>
							{#if isAdmin}<th class="py-1.5 text-right">Actions</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each filteredSlots as s (s.id)}
							<tr class="border-b border-blue-100" data-testid="slot-row-{s.id}">
								<td class="py-2">
									<span class="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-800">expected</span>
									<span class="ml-2">{slotAllowedNames(s.id).join(' or ')}</span>
								</td>
								<td class="py-2" data-testid="slot-current-{s.id}">{slotCurrentName(s.id, s.current_item)}</td>
								<td class="py-2">{locationName(s.location_id)}</td>
								<td class="py-2 text-right font-medium">{s.expected_quantity}</td>
								{#if isAdmin}
									<td class="py-2 text-right">
										<form method="POST" action="?/setSlotItem" class="inline-flex items-center gap-1">
											<input type="hidden" name="slotId" value={s.id} />
											<select name="currentItem" class="rounded border border-zinc-300 px-1 py-0.5 text-xs" data-testid="slot-set-current-{s.id}">
												<option value="">— empty —</option>
												{#each slotAllowedItems.filter((a) => a.slot_id === s.id) as a (a.item_id)}
													<option value={a.item_id} selected={s.current_item === a.item_id}>{phItemName(a.item_id)}</option>
												{/each}
											</select>
											<button type="submit" class="rounded bg-blue-600 px-2 py-0.5 text-xs text-white">Set</button>
										</form>
										<form method="POST" action="?/deleteSlot" class="ml-3 inline" data-testid="slot-delete-{s.id}">
											<input type="hidden" name="slotId" value={s.id} />
											<button type="submit" class="text-red-600 hover:underline">Delete</button>
										</form>
								</td>
						{/if}
						</tr>
					{/each}
					</tbody>
				</table>
			{/if}
		</section>
	{/if}

	<!-- Add placeholder + slot (admin) -->
	{#if isAdmin}
		<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
			<h2 class="text-lg font-medium">Add placeholder or slot</h2>
			<div class="mt-4 grid grid-cols-2 gap-6 text-sm">
				<form method="POST" action="?/addPlaceholder" class="rounded border border-zinc-200 p-4" data-testid="add-placeholder-form">
					<h3 class="font-medium">Placeholder</h3>
					<label class="mt-2 block">
						<span class="text-zinc-600">Item</span>
						<select name="itemId" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="ph-add-item">
							<option value="">— pick an item —</option>
							{#each catalogItems as it (it.id)}
								<option value={it.id}>{it.name}</option>
							{/each}
						</select>
					</label>
					<label class="mt-2 block">
						<span class="text-zinc-600">Location</span>
						<select name="locationId" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="ph-add-location">
							<option value="">— pick a location —</option>
							{#each flatLocationOptions as o (o.value)}
								<option value={o.value}>{o.label}</option>
							{/each}
						</select>
					</label>
					<label class="mt-2 block">
						<span class="text-zinc-600">Expected quantity</span>
						<input type="number" name="quantity" min="1" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="ph-add-qty" />
					</label>
					<button type="submit" class="mt-3 rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white">Add placeholder</button>
				</form>
				<form method="POST" action="?/addSlot" class="rounded border border-zinc-200 p-4" data-testid="add-slot-form">
					<h3 class="font-medium">Either-or slot</h3>
					<label class="mt-2 block">
						<span class="text-zinc-600">Location</span>
						<select name="locationId" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="slot-add-location">
							<option value="">— pick a location —</option>
							{#each flatLocationOptions as o (o.value)}
								<option value={o.value}>{o.label}</option>
							{/each}
						</select>
					</label>
					<label class="mt-2 block">
						<span class="text-zinc-600">Expected quantity</span>
						<input type="number" name="quantity" min="1" required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" data-testid="slot-add-qty" />
					</label>
					<label class="mt-2 block">
						<span class="text-zinc-600">Allowed items (pick one or more)</span>
						<div class="mt-1 max-h-32 overflow-y-auto rounded border border-zinc-300 p-2" data-testid="slot-add-allowed">
							{#each catalogItems as it (it.id)}
								<label class="flex items-center gap-1.5 py-0.5">
									<input type="checkbox" name="allowedItemIds" value={it.id} class="h-3.5 w-3.5" />
									{it.name}
								</label>
							{/each}
						</div>
					</label>
					<button type="submit" class="mt-3 rounded bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white">Add slot</button>
				</form>
			</div>
		</section>
	{/if}
</div>
