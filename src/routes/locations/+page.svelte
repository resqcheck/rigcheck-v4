<script lang="ts">
	import type { PageProps, ActionData } from './$types';
	import { LOCATION_TYPES } from '#lib/auth-helpers';
	import { buildLocationTree, type LocationNode } from '#lib/locations';

	let { form, data }: PageProps = $props();
	type M = { org_id: string; user_id: string; username: string; display_name: string; role: string; active: boolean };
	type O = { id: string; name: string; code: string };
	const me = $derived(data.me as M);
	const org = $derived(data.org as O);
	const locations = $derived(
		(data.locations as
			| {
					id: string;
					org_id: string;
					parent_id: string | null;
					name: string;
					type: string;
					sort_order: number;
					created_at: string;
				}[]
			| undefined) ?? []
	);
	const isAdmin = $derived(data.isAdmin as boolean);
	const tree = $derived(buildLocationTree(locations));
	type Flash = { kind: 'ok' | 'error'; message: string };
	const flash = $derived(((form as ActionData | null)?.flash ?? null) as Flash | null);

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
				</div>
			{/each}
		</section>
	{/if}
</div>

{#snippet renderRow (node: LocationNode, depth: number)}
	<li style="padding-left: {depth * 18}px" class="py-1">
		<div class="flex items-center gap-2">
			<span class="font-medium">{node.name}</span>
			<span class="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600">{node.type}</span>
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
