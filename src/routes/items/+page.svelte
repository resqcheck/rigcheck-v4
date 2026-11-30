<script lang="ts">
	import type { PageProps, ActionData } from './$types';
	import type { ItemRow } from './+page.server';

	let { form, data }: PageProps = $props();
	const items = $derived((data as { items: ItemRow[] }).items ?? []);
	const org = $derived((data as { org: { id: string; name: string; code: string } | null }).org);
	const flash = $derived(((form as ActionData | null)?.flash ?? null) as
		| { kind: 'ok' | 'error'; message: string }
		| null);

	// Per-item settings checkboxes: an unchecked checkbox submits no
	// value, so the server reads `form.get('x') !== null` as the flag.
</script>

<div class="mx-auto mt-10 max-w-4xl px-4">
	<div class="flex items-baseline justify-between">
		<h1 class="text-2xl font-semibold">Items</h1>
		<span class="text-sm text-zinc-500">{org?.name}</span>
	</div>

	{#if flash}
		<div class="mt-4 rounded border p-3 text-sm {flash.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}">
			{flash.message}
		</div>
	{/if}

	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<h2 class="text-lg font-medium">Add an item</h2>
		<form method="POST" action="?/add" class="mt-4 grid grid-cols-2 gap-4 text-sm">
			<label class="block">
				<span class="text-zinc-600">Name</span>
				<input name="name" required autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
			</label>
			<label class="block">
				<span class="text-zinc-600">Category</span>
				<input name="category" autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
			</label>
			<label class="block">
				<span class="text-zinc-600">Unit</span>
				<input name="unit" autocomplete="off" placeholder="vial, box, piece" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
			</label>
			<div class="col-span-2 flex flex-wrap gap-4 text-sm">
				<label class="flex items-center gap-2">
					<input type="checkbox" name="tracksLot" class="h-4 w-4" /> records lot
				</label>
				<label class="flex items-center gap-2">
					<input type="checkbox" name="tracksExpiration" class="h-4 w-4" /> records expiration
				</label>
				<label class="flex items-center gap-2">
					<input type="checkbox" name="serialized" class="h-4 w-4" data-testid="add-serialized-toggle" /> serialized
				</label>
			</div>
			<label class="block">
				<span class="text-zinc-600">Serial number (serialized)</span>
				<input name="serialNumber" autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
			</label>
			<label class="block">
				<span class="text-zinc-600">Assigned name (serialized, e.g. "Stair chair 1")</span>
				<input name="assignedName" autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
			</label>
			<div class="col-span-2">
				<button type="submit" class="rounded bg-zinc-900 px-4 py-2 font-medium text-white">Add item</button>
			</div>
		</form>
	</section>

	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<h2 class="text-lg font-medium">Catalog</h2>
		{#if items.length === 0}
			<p class="mt-3 text-sm text-zinc-500">No items yet.</p>
		{:else}
			<table class="mt-4 w-full text-sm">
				<thead>
					<tr class="border-b border-zinc-200 text-left text-zinc-500">
						<th class="py-2">Item</th>
						<th class="py-2">Lot</th>
						<th class="py-2">Expiration</th>
						<th class="py-2">Serialized</th>
						<th class="py-2 text-right">Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each items as item (item.id)}
						<tr class="border-b border-zinc-100" data-testid="item-row-{item.id}">
							<td class="py-3">
								<div class="font-medium">{item.name}</div>
								<div class="text-xs text-zinc-500">
									{item.category ? `${item.category}` : ''}{item.category && item.unit ? ' · ' : ''}{item.unit ?? ''}
								</div>
							</td>
							<td class="py-3">{item.tracks_lot ? 'yes' : '—'}</td>
							<td class="py-3">{item.tracks_expiration ? 'yes' : '—'}</td>
							<td class="py-3">
								{#if item.serialized}
									<div class="font-medium">{item.serial_number}</div>
									{#if item.assigned_name}
										<div class="text-xs text-zinc-500">{item.assigned_name}</div>
									{/if}
								{:else}—{/if}
							</td>
							<td class="py-3 text-right">
								<form method="POST" action="?/delete" class="inline">
									<input type="hidden" name="itemId" value={item.id} />
									<button type="submit" class="text-red-600 hover:underline" data-testid="item-delete-{item.id}">Delete</button>
								</form>
							</td>
						</tr>
						<!-- Per-item settings: re-set lot / expiration / serialized tracking -->
						<tr class="border-b border-zinc-50 bg-zinc-50/50">
							<td class="px-3 py-2" colspan="5">
								<form method="POST" action="?/updateSettings" class="flex flex-wrap items-center gap-4 text-xs text-zinc-600" data-testid="item-settings-{item.id}">
									<input type="hidden" name="itemId" value={item.id} />
									<input type="hidden" name="serialNumber" value={item.serial_number ?? ''} />
									<input type="hidden" name="assignedName" value={item.assigned_name ?? ''} />
									<label class="flex items-center gap-1">
										<input type="checkbox" name="tracksLot" checked={item.tracks_lot} class="h-3.5 w-3.5" /> lot
									</label>
									<label class="flex items-center gap-1">
										<input type="checkbox" name="tracksExpiration" checked={item.tracks_expiration} class="h-3.5 w-3.5" /> expiration
									</label>
									<label class="flex items-center gap-1">
										<input type="checkbox" name="serialized" checked={item.serialized} class="h-3.5 w-3.5" /> serialized
									</label>
									<button type="submit" class="text-blue-600 hover:underline">Save settings</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
</div>