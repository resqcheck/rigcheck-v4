<script lang="ts">
	import type { PageProps, ActionData } from './$types';
	import { LOCATION_TYPES } from '#lib/auth-helpers';
	import { buildLocationTree, type LocationNode } from '#lib/locations';

	let { form, data }: PageProps = $props();
	type M = { org_id: string; user_id: string; username: string; display_name: string; role: string; active: boolean };
	type O = { id: string; name: string; code: string };
	type LocRow = {
		id: string;
		org_id: string;
		parent_id: string | null;
		name: string;
		type: string;
		sort_order: number;
		created_at: string;
		sealable?: boolean;
	};
	const me = $derived(data.me as M);
	const org = $derived(data.org as O);
	const locations = $derived((data.locations as LocRow[] | undefined) ?? []);
	const isAdmin = $derived(data.isAdmin as boolean);
	const tree = $derived(buildLocationTree(locations));
	type Flash = { kind: 'ok' | 'error'; message: string };
	const flash = $derived(((form as ActionData | null)?.flash ?? null) as Flash | null);

	// Slice 05: seal status map, seal events, and container move log.
	type SealStatus = {
		location_id: string;
		org_id: string;
		sealable: boolean;
		needs_restock: boolean;
		status: 'sealed' | 'broken' | 'never_sealed';
		seal_number: string | null;
		sealed_by: string | null;
		sealed_at: string | null;
		broken_at: string | null;
		break_reason: string | null;
	};
	type SealEvent = {
		id: string;
		location_id: string;
		event_type: 'seal' | 'break';
		seal_number: string | null;
		reason: string | null;
		created_at: string;
	};
	type MoveLog = {
		id: string;
		location_id: string;
		from_parent_id: string | null;
		to_parent_id: string | null;
		moved_by: string;
		reason: string;
		created_at: string;
	};
	const sealStatus = $derived((data.sealStatus as SealStatus[] | undefined) ?? []);
	const sealEvents = $derived((data.sealEvents as SealEvent[] | undefined) ?? []);
	const locationMoves = $derived((data.locationsMoves as MoveLog[] | undefined) ?? []);

	// Map: location id -> its seal status row.
	const sealByLoc = $derived.by(() => {
		const m = new Map<string, SealStatus>();
		for (const s of sealStatus) m.set(s.location_id, s);
		return m;
	});
	// Map: location id -> its seal event history (oldest first).
	const sealEventsByLoc = $derived.by(() => {
		const m = new Map<string, SealEvent[]>();
		for (const e of sealEvents) {
			const arr = m.get(e.location_id) ?? [];
			arr.push(e);
			m.set(e.location_id, arr);
		}
		return m;
	});
	// Map: location id -> its container move log (oldest first).
	const movesByLoc = $derived.by(() => {
		const m = new Map<string, MoveLog[]>();
		for (const mv of locationMoves) {
			const arr = m.get(mv.location_id) ?? [];
			arr.push(mv);
			m.set(mv.location_id, arr);
		}
		return m;
	});

	// The add-location form's sealable checkbox.
	let sealableChecked = $state(false);

	// Flatten the tree into a list of (label, value) pairs for the
	// parent dropdowns, indented to show nesting.
	const parentOptions = $derived(flattenParents(tree));

	function flattenParents(nodes: LocationNode[], depth = 0): { label: string; value: string }[] {
		const out: { label: string; value: string }[] = [];
		for (const n of nodes) {
			out.push({ label: `${' '.repeat(depth)}${n.name} (${n.type})`, value: n.id });
			out.push(...flattenParents(n.children, depth + 1));
		}
		return out;
	}

	// Collect every node in the tree (for the move/rename/delete forms).
	function collectAll(nodes: LocationNode[]): LocationNode[] {
		const out: LocationNode[] = [];
		for (const n of nodes) {
			out.push(n);
			out.push(...collectAll(n.children));
		}
		return out;
	}
	const allNodes = $derived(collectAll(tree));

	// A node has children if any of the flat rows reference it as parent.
	const hasChildren = (id: string): boolean => locations.some((l) => l.parent_id === id);

	// The location row for a given id (for the sealable flag display).
	const locById = $derived.by(() => {
		const m = new Map<string, LocRow>();
		for (const l of locations) m.set(l.id, l);
		return m;
	});
</script>

<div class="mx-auto mt-10 max-w-4xl px-4">
	<div class="flex items-baseline justify-between">
		<h1 class="text-2xl font-semibold">Locations</h1>
		<span class="text-sm text-zinc-500">{org?.name}</span>
	</div>

	{#if flash}
		<div class="mt-4 rounded border p-3 text-sm {flash.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}">
			{flash.message}
		</div>
	{/if}

	{#if isAdmin}
		<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
			<h2 class="text-lg font-medium">Add a location</h2>
			<form method="POST" action="?/add" class="mt-4 grid grid-cols-2 gap-4 text-sm">
				<label class="block">
					<span class="text-zinc-600">Name</span>
					<input name="name" required autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
				</label>
				<label class="block">
					<span class="text-zinc-600">Type</span>
					<select name="type" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2">
						{#each LOCATION_TYPES as t}
							<option value={t}>{t}</option>
						{/each}
					</select>
				</label>
				<label class="block">
					<span class="text-zinc-600">Parent (blank = top level)</span>
					<select name="parentId" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2">
						<option value="">— top level —</option>
						{#each parentOptions as p (p.value)}
							<option value={p.value}>{p.label}</option>
						{/each}
					</select>
				</label>
				<label class="flex items-center gap-2" data-testid="add-sealable-checkbox">
					<input type="checkbox" name="sealable" class="rounded border-zinc-300" />
					<span class="text-zinc-600">Sealable (can hold a seal number)</span>
				</label>
				<div class="col-span-2">
					<button type="submit" class="rounded bg-zinc-900 px-4 py-2 font-medium text-white">Add location</button>
				</div>
			</form>
		</section>
	{/if}

	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<h2 class="text-lg font-medium">Tree</h2>
		{#if tree.length === 0}
			<p class="mt-3 text-sm text-zinc-500">No locations yet.</p>
		{:else}
			<ul class="mt-3 list-none space-y-1 text-sm">
				{#each tree as node (node.id)}
					{@render renderRow(node, 0)}
				{/each}
			</ul>
		{/if}
	</section>

	{#if isAdmin}
		<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
			<h2 class="text-lg font-medium">Edit</h2>
			{#if allNodes.length === 0}
				<p class="mt-3 text-sm text-zinc-500">Nothing to edit yet.</p>
			{/if}
			{#each allNodes as node (node.id)}
					{@const seal = sealByLoc.get(node.id)}
					{@const sealEventsForLoc = sealEventsByLoc.get(node.id) ?? []}
					{@const movesForLoc = movesByLoc.get(node.id) ?? []}
				<div class="mt-4 rounded border border-zinc-100 p-3 text-sm" data-testid="loc-card-{node.id}">
					<div class="font-medium" data-testid="loc-name-{node.id}">{node.name} <span class="text-zinc-400">({node.type})</span></div>

					<!-- Rename -->
					<form method="POST" action="?/rename" class="mt-2 flex items-center gap-2">
						<input type="hidden" name="locationId" value={node.id} />
						<input name="newName" value={node.name} required class="w-48 rounded border border-zinc-300 px-2 py-1" />
						<button type="submit" class="text-blue-600 hover:underline">Rename</button>
					</form>

					<!-- Move to a new parent (or top level) -->
					<form method="POST" action="?/move" class="mt-2 flex items-center gap-2">
						<input type="hidden" name="locationId" value={node.id} />
						<span class="text-zinc-500">Move under</span>
						<select name="newParentId" class="rounded border border-zinc-300 px-2 py-1">
							<option value="">— top level —</option>
							{#each parentOptions as p (p.value)}
								{#if p.value !== node.id}
									<option value={p.value}>{p.label}</option>
							{/if}
							{/each}
						</select>
						<input name="moveReason" placeholder="Reason for move (required if sealable)" autocomplete="off" class="w-48 rounded border border-zinc-300 px-2 py-1" data-testid="loc-move-reason-{node.id}" />
						<button type="submit" class="text-blue-600 hover:underline">Move</button>
					</form>

					<!-- Clone the whole subtree under a new name / new parent -->
<form method="POST" action="?/clone" class="mt-2 flex flex-wrap items-center gap-2" data-testid="loc-clone-{node.id}">
  <input type="hidden" name="locationId" value={node.id} />
  <span class="text-zinc-500">Clone as</span>
  <input
    name="newName"
    required
    placeholder={node.name + ' (copy)'}
    autocomplete="off"
    class="w-40 rounded border border-zinc-300 px-2 py-1"
  />
  <select name="newParentId" class="rounded border border-zinc-300 px-2 py-1">
    <option value="">— top level —</option>
    {#each parentOptions as p (p.value)}
      {#if p.value !== node.id}
        <option value={p.value}>{p.label}</option>
      {/if}
    {/each}
  </select>
  <button type="submit" class="text-blue-600 hover:underline">Clone layout</button>
</form>
<!-- Delete -->
					{#if hasChildren(node.id)}
						<form method="POST" action="?/delete" class="mt-2">
							<input type="hidden" name="locationId" value={node.id} />
							<button type="submit" disabled class="cursor-not-allowed text-zinc-400" title="Delete the sublocations under it first.">
								Delete
							</button>
						</form>
					{:else}
						<form method="POST" action="?/delete" class="mt-2">
							<input type="hidden" name="locationId" value={node.id} />
							<button type="submit" class="text-red-600 hover:underline">Delete</button>
						</form>
					{/if}


					{#if seal}
						<div class="mt-3 rounded border border-zinc-100 bg-zinc-50 p-2" data-testid="loc-seal-card-{node.id}">
							<div class="flex flex-wrap items-center gap-2 text-xs" data-testid="loc-seal-status-{node.id}">
								{#if seal.status === 'sealed'}
									<span class="rounded bg-green-100 px-1.5 py-0.5 font-medium text-green-700" data-testid="seal-badge-sealed">
										Sealed #{seal.seal_number ?? '??'}
									</span>
									{#if seal.sealed_at}<span class="text-zinc-500">{new Date(seal.sealed_at).toLocaleString()}</span>{/if}
								{:else if seal.status === 'broken'}
									<span class="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800" data-testid="seal-badge-broken">
										{#if seal.needs_restock}Opened, needs restock{:else}Unsealed{/if}
									</span>
									{#if seal.break_reason}<span class="text-zinc-500">Reason: {seal.break_reason}</span>{/if}
								{:else}
									<span class="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-600" data-testid="seal-badge-unsealed">Unsealed</span>
								{/if}
								{#if seal.sealable}
									<span class="text-zinc-400">· sealable</span>
								{/if}
							</div>

						<!-- Sealable toggle -->
						<form method="POST" action="?/setSealable" class="mt-2 flex items-center gap-2 text-xs">
							<input type="hidden" name="locationId" value={node.id} />
							{#if !seal.sealable}
								<button type="submit" class="text-blue-600 hover:underline" name="sealable" value="on" data-testid="loc-mark-sealable-{node.id}">Mark as sealable</button>
							{:else}
								<button type="submit" class="text-zinc-500 hover:underline" data-testid="loc-unmark-sealable-{node.id}">Unmark as sealable</button>
							{/if}
						</form>

						<!-- Seal / Break forms (admin only) -->
						{#if isAdmin && seal.sealable}
							{#if seal.status === 'sealed'}
								<!-- Break the current seal -->
								<form method="POST" action="?/breakSeal" class="mt-2 flex flex-wrap items-center gap-2 text-xs" data-testid="loc-break-form-{node.id}">
									<input type="hidden" name="locationId" value={node.id} />
									<span class="text-zinc-500">Break seal</span>
									<input name="breakReason" required autocomplete="off" placeholder="Reason (e.g. opened on a call)" class="w-48 rounded border border-zinc-300 px-2 py-1" data-testid="loc-break-reason-{node.id}" />
									<button type="submit" class="text-amber-700 hover:underline">Break</button>
								</form>
							{:else}
								<!-- Seal (new seal or re-seal) -->
								<form method="POST" action="?/seal" class="mt-2 flex flex-wrap items-center gap-2 text-xs" data-testid="loc-seal-form-{node.id}">
									<input type="hidden" name="locationId" value={node.id} />
									<span class="text-zinc-500">{seal.status === 'broken' ? 'Re-seal' : 'Seal'}</span>
									<input name="sealNumber" required autocomplete="off" placeholder="Seal number" class="w-32 rounded border border-zinc-300 px-2 py-1" data-testid="loc-seal-number-{node.id}" />
									<button type="submit" class="text-green-700 hover:underline">{seal.status === 'broken' ? 'Re-seal' : 'Seal'}</button>
								</form>
							{/if}
						{/if}

						<!-- Seal history -->
						{#if sealEventsForLoc.length}
							<details class="mt-2 text-xs" data-testid="loc-seal-history-{node.id}">
								<summary class="cursor-pointer text-zinc-500 hover:underline">Seal history ({sealEventsForLoc.length})</summary>
								<ul class="mt-1 space-y-1 text-zinc-600">
									{#each sealEventsForLoc as ev (ev.id)}
										<li>
											<span class="rounded px-1 text-[10px] {ev.event_type === 'seal' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-800'}">
												{ev.event_type === 'seal' ? 'Sealed #' + (ev.seal_number ?? '??') : 'Broken'}
											</span>
											{#if ev.seal_number} <span class="text-zinc-500">#{ev.seal_number}</span>{/if}
											{#if ev.reason}<span class="text-zinc-500"> — {ev.reason}</span>{/if}
											<span class="text-zinc-400">{new Date(ev.created_at).toLocaleString()}</span>
									</li>
								{/each}
							</ul>
							</details>
						{/if}

						<!-- Container move log -->
						{#if movesForLoc.length}
							<details class="mt-1 text-xs" data-testid="loc-move-log-{node.id}">
								<summary class="cursor-pointer text-zinc-500 hover:underline">Move log ({movesForLoc.length})</summary>
								<ul class="mt-1 space-y-1 text-zinc-600">
									{#each movesForLoc as mv (mv.id)}
										<li>{mv.reason} <span class="text-zinc-400">{new Date(mv.created_at).toLocaleString()}</span></li>
								{/each}
							</ul>
							</details>
						{/if}
					</div>
					{/if}

				</div>
			{/each}
		</section>
	{/if}
</div>

{#snippet renderRow (node: LocationNode, depth: number)}
	{@const rowSeal = sealByLoc.get(node.id)}
	<li style="padding-left: {depth * 18}px" class="py-1">
		<div class="flex items-center gap-2" data-testid="tree-row-{node.id}">
			<span class="font-medium">{node.name}</span>
			<span class="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600">{node.type}</span>
			{#if rowSeal}
				{#if rowSeal.status === 'sealed'}
					<span class="rounded bg-green-100 px-1 py-0.5 text-[10px] font-medium text-green-700">Sealed #{rowSeal.seal_number ?? '??'}</span>
				{:else if rowSeal.status === 'broken'}
					<span class="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-800">{#if rowSeal.needs_restock}Needs restock{:else}Unsealed{/if}</span>
				{/if}
			{/if}
		</div>
		{#if node.children.length}
			<ul class="mt-1 list-none">
				{#each node.children as child (child.id)}
					{@render renderRow(child, depth + 1)}
				{/each}
			</ul>
		{/if}
	</li>
{/snippet}
