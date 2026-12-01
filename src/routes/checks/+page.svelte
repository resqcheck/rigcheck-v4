<script lang="ts">
	import type { PageProps, ActionData } from './$types';
	import type { LocationRow } from '#lib/locations';
	import { buildLocationTree, type LocationNode } from '#lib/locations';
	import type { TemplateRow, FieldRow, SectionRow, LineRow, SlotRow, ItemRow, PlaceholderRow } from './+page.server';

	let { form, data }: PageProps = $props();
	type M = { org_id: string; user_id: string; username: string; display_name: string; role: string; active: boolean };
	type O = { id: string; name: string; code: string };
	const me = $derived(data.me as M);
	const org = $derived(data.org as O);
	const locations = $derived((data.locations as LocationRow[] | undefined) ?? []);
	const templates = $derived((data.templates as TemplateRow[] | undefined) ?? []);
	const fields = $derived((data.fields as FieldRow[] | undefined) ?? []);
	const sections = $derived((data.sections as SectionRow[] | undefined) ?? []);
	const lines = $derived((data.lines as LineRow[] | undefined) ?? []);
	const slots = $derived((data.slots as SlotRow[] | undefined) ?? []);
	const items = $derived((data.items as ItemRow[] | undefined) ?? []);
	const placeholders = $derived((data.placeholders as PlaceholderRow[] | undefined) ?? []);
	const isAdmin = $derived(data.isAdmin as boolean);
	type Flash = { kind: 'ok' | 'error'; message: string };
	const flash = $derived(((form as ActionData | null)?.flash ?? null) as Flash | null);

	// Location tree for the target / sublocation dropdowns.
	const tree = $derived(buildLocationTree(locations));

	// Flatten the tree into a list of (label, value) pairs for the
	// target / sublocation dropdowns, indented to show nesting.
	const locationOptions = $derived(flattenLocations(tree));

	function flattenLocations(nodes: LocationNode[], depth = 0): { label: string; value: string }[] {
		const out: { label: string; value: string }[] = [];
		for (const n of nodes) {
			out.push({ label: `${' '.repeat(depth)}${n.name} (${n.type})`, value: n.id });
			out.push(...flattenLocations(n.children, depth + 1));
		}
		return out;
	}

	// Location id -> row (for name lookup).
	const locById = $derived.by(() => {
		const m = new Map<string, LocationRow>();
		for (const l of locations) m.set(l.id, l);
		return m;
	});

	// Map: template id -> its fields / sections / lines.
	const fieldsByTpl = $derived.by(() => {
		const m = new Map<string, FieldRow[]>();
		for (const f of fields) {
			const arr = m.get(f.template_id) ?? [];
			arr.push(f);
			m.set(f.template_id, arr);
		}
		return m;
	});

	const sectionsByTpl = $derived.by(() => {
		const m = new Map<string, SectionRow[]>();
		for (const s of sections) {
			const arr = m.get(s.template_id) ?? [];
			arr.push(s);
			m.set(s.template_id, arr);
		}
		return m;
	});

	// Return the location dropdown options for locations that are
	// inside (descendants of) a given target location id.
	function sublocationOptionsFor(targetId: string, locs: LocationRow[], idMap: Map<string, LocationRow>): { label: string; value: string }[] {
		const ids = new Set<string>();
		const queue = [targetId];
		while (queue.length) {
			const cur = queue.pop()!;
			for (const l of locs) {
				if (l.parent_id === cur) {
					ids.add(l.id);
					queue.push(l.id);
				}
			}
		}
		const out: { label: string; value: string }[] = [];
		for (const l of locs) {
			if (ids.has(l.id)) out.push({ label: `${l.name} (${l.type})`, value: l.id });
		}
		return out;
	}

	const linesBySec = $derived.by(() => {
		const m = new Map<string, LineRow[]>();
		for (const l of lines) {
			const arr = m.get(l.section_id) ?? [];
			arr.push(l);
			m.set(l.section_id, arr);
		}
		return m;
	});

	// Map: sublocation id -> its placeholders (for pre-fill display).
	const phByLoc = $derived.by(() => {
		const m = new Map<string, PlaceholderRow[]>();
		for (const p of placeholders) {
			const arr = m.get(p.location_id) ?? [];
			arr.push(p);
			m.set(p.location_id, arr);
		}
		return m;
	});

	// Map: sublocation id -> its slots (for pre-fill display).
	const slotsByLoc = $derived.by(() => {
		const m = new Map<string, SlotRow[]>();
		for (const s of slots) {
			const arr = m.get(s.location_id) ?? [];
			arr.push(s);
			m.set(s.location_id, arr);
		}
		return m;
	});

	// Map: location id -> its direct children that are sealable.
	const sealableChildren = $derived.by(() => {
		const m = new Map<string, LocationRow[]>();
		for (const l of locations) {
			if (l.parent_id && l.sealable) {
				const arr = m.get(l.parent_id) ?? [];
				arr.push(l);
				m.set(l.parent_id, arr);
			}
		}
		return m;
	});

	// Item id -> item row.
	const itemById = $derived.by(() => {
		const m = new Map<string, ItemRow>();
		for (const i of items) m.set(i.id, i);
		return m;
	});

	// Slot id -> slot row.
	const slotById = $derived.by(() => {
		const m = new Map<string, SlotRow>();
		for (const s of slots) m.set(s.id, s);
		return m;
	});
</script>

<div class="mx-auto mt-10 max-w-4xl px-4">
	<div class="flex items-baseline justify-between">
		<h1 class="text-2xl font-semibold">Checks</h1>
		<span class="text-sm text-zinc-500">{org?.name}</span>
	</div>

	{#if flash}
		<div class="mt-4 rounded border p-3 text-sm {flash.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}">
			{flash.message}
		</div>
	{/if}

	{#if isAdmin}
		<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
			<h2 class="text-lg font-medium">New check template</h2>
			<form method="POST" action="?/create" class="mt-4 grid grid-cols-2 gap-4 text-sm">
				<label class="block">
					<span class="text-zinc-600">Name</span>
					<input name="name" required autocomplete="off" placeholder="Ambulance 1A daily" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
				</label>
				<label class="block">
					<span class="text-zinc-600">Assigned role</span>
					<select name="assignedRole" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2">
						<option value="crew">Crew</option>
						<option value="supervisor">Supervisor</option>
					</select>
				</label>
				<label class="block">
					<span class="text-zinc-600">Target location</span>
					<select name="targetLocationId" required class="mt-1 w-full rounded border border-zinc-300 px-3 py-2">
						<option value="" disabled>— pick a location —</option>
						{#each locationOptions as loc (loc.value)}
							<option value={loc.value}>{loc.label}</option>
						{/each}
					</select>
				</label>
				<label class="block">
					<span class="text-zinc-600">Category filter (partial check, blank = whole location)</span>
					<input name="categoryFilter" autocomplete="off" placeholder="IV and medication administration" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
				</label>
				<div class="col-span-2">
					<button type="submit" class="rounded bg-zinc-900 px-4 py-2 font-medium text-white">Create template</button>
				</div>
			</form>
		</section>
	{/if}

	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<h2 class="text-lg font-medium">Templates</h2>
		<div class="mt-3 space-y-3">
			{#each templates as tpl (tpl.id)}
				{@const tplFields = fieldsByTpl.get(tpl.id) ?? []}
				{@const tplSections = sectionsByTpl.get(tpl.id) ?? []}
					{@const sublocationOptions = sublocationOptionsFor(tpl.target_location_id, locations, locById)}
				<div class="rounded border border-zinc-100 p-4 text-sm" data-testid="template-card-{tpl.name}">
					<div class="flex items-center justify-between">
						<div>
							<span class="font-medium" data-testid="template-name-{tpl.name}">{tpl.name}</span>
							<span class="ml-2 text-zinc-500">
								targets {locById.get(tpl.target_location_id)?.name ?? '?'}
								· {tpl.assigned_role}
								{#if tpl.category_filter} · partial ({tpl.category_filter}){/if}
							</span>
						</div>
						{#if isAdmin}
							<form method="POST" action="?/delete" class="text-xs">
								<input type="hidden" name="templateId" value={tpl.id} />
								<button type="submit" class="text-red-600 hover:underline" data-testid="delete-template-{tpl.name}">Delete</button>
							</form>
						{/if}
					</div>

					<!-- Edit template details (admin) -->
					{#if isAdmin}
						<details class="mt-2 text-xs">
							<summary class="cursor-pointer text-zinc-500 hover:underline">Edit details</summary>
							<form method="POST" action="?/update" class="mt-2 grid grid-cols-2 gap-2">
								<input type="hidden" name="templateId" value={tpl.id} />
								<label class="block">
									<span class="text-zinc-600">Name</span>
									<input name="name" value={tpl.name} required class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" />
								</label>
								<label class="block">
									<span class="text-zinc-600">Assigned role</span>
									<select name="assignedRole" value={tpl.assigned_role} class="mt-1 w-full rounded border border-zinc-300 px-2 py-1">
										<option value="crew">Crew</option>
										<option value="supervisor">Supervisor</option>
									</select>
								</label>
								<label class="block">
									<span class="text-zinc-600">Target location</span>
									<select name="targetLocationId" value={tpl.target_location_id} class="mt-1 w-full rounded border border-zinc-300 px-2 py-1">
										{#each locationOptions as loc (loc.value)}
											<option value={loc.value}>{loc.label}</option>
										{/each}
									</select>
								</label>
								<label class="block">
									<span class="text-zinc-600">Category filter (blank = whole location)</span>
									<input name="categoryFilter" value={tpl.category_filter ?? ''} autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-2 py-1" />
								</label>
								<div class="col-span-2">
									<button type="submit" class="text-blue-600 hover:underline">Save details</button>
								</div>
							</form>
						</details>
					{/if}

					<!-- Crew & shift fields -->
					<div class="mt-3 rounded border border-zinc-100 bg-zinc-50 p-3">
						<h3 class="text-xs font-semibold text-zinc-700">Crew &amp; shift fields</h3>
						<ul class="mt-2 space-y-1 text-xs">
							{#each tplFields as f (f.id)}
								<li class="flex items-center gap-2" data-testid="check-field-{f.label}">
									<span>{f.label}</span>
									<span class="rounded bg-zinc-200 px-1 text-[10px] text-zinc-600">{f.field_type}</span>
									{#if f.options}<span class="text-zinc-400">({f.options})</span>{/if}
									{#if isAdmin}
										<form method="POST" action="?/deleteField" class="ml-auto">
											<input type="hidden" name="fieldId" value={f.id} />
											<button type="submit" class="text-red-500 hover:underline">remove</button>
										</form>
									{/if}
								</li>
							{:else}
								<li class="text-zinc-400">No fields yet.</li>
							{/each}
						</ul>
						{#if isAdmin}
							<form method="POST" action="?/addField" class="mt-2 flex flex-wrap items-center gap-2" data-testid="add-field-form">
								<input type="hidden" name="templateId" value={tpl.id} />
								<input name="fieldLabel" required placeholder="Label" autocomplete="off" class="w-36 rounded border border-zinc-300 px-2 py-1" />
								<select name="fieldType" class="rounded border border-zinc-300 px-2 py-1">
									<option value="text">text</option>
									<option value="number">number</option>
									<option value="yes_no">yes/no</option>
									<option value="pick_list">pick-list</option>
								</select>
								<input name="fieldOptions" placeholder="Options (pick-list, one per line)" autocomplete="off" class="w-48 rounded border border-zinc-300 px-2 py-1" />
								<button type="submit" class="text-blue-600 hover:underline">Add field</button>
							</form>
						{/if}
					</div>

					<!-- Sections -->
					<div class="mt-3 rounded border border-zinc-100 bg-zinc-50 p-3">
						<h3 class="text-xs font-semibold text-zinc-700">Sections</h3>
						{#each tplSections as sec (sec.id)}
							{@const secLines = linesBySec.get(sec.id) ?? []}
							{@const secSub = sec.sublocation_id ? locById.get(sec.sublocation_id) : null}
							<div class="mt-2 rounded border border-zinc-200 bg-white p-3" data-testid="check-section-{sec.sublocation_id ?? sec.category_scope ?? sec.id}">
								<div class="flex items-center justify-between text-xs">
									<span class="font-medium">
										{sec.sublocation_id ? secSub?.name ?? '?' : sec.category_scope}
										<span class="text-zinc-400">
											{sec.sublocation_id ? `(${secSub?.type ?? '?'})` : '(category scope)'}
										</span>
									</span>
									{#if isAdmin}
										<form method="POST" action="?/deleteSection" class="inline">
											<input type="hidden" name="sectionId" value={sec.id} />
											<button type="submit" class="text-red-500 hover:underline">remove</button>
										</form>
									{/if}
								</div>
								<!-- Existing lines -->
								<ul class="mt-2 space-y-1 text-xs">
									{#each secLines as ln (ln.id)}
										{@const slotRow = ln.slot_id ? slotById.get(ln.slot_id) : null}
										<li class="flex items-center gap-2" data-testid="check-line-{ln.label}">
											<span>{ln.label}</span>
											<span class="rounded bg-zinc-100 px-1 text-[10px] text-zinc-500">{ln.line_type}</span>
											{#if ln.line_type === 'number'}
												<span class="text-zinc-500">amber &lt; {ln.amber_below} · red &lt; {ln.red_below}</span>
											{/if}
											{#if slotRow}
												<span class="text-zinc-400">slot: {slotRow.expected_quantity} in slot</span>
											{/if}
											{#if ln.sealable_location_id}
												<span class="text-zinc-400">seal: {locById.get(ln.sealable_location_id)?.name ?? '?'}</span>
											{/if}
											{#if isAdmin}
												<form method="POST" action="?/deleteLine" class="ml-auto">
													<input type="hidden" name="lineId" value={ln.id} />
													<button type="submit" class="text-red-500 hover:underline">remove</button>
												</form>
											{/if}
										</li>
									{:else}
										<li class="text-zinc-400">No lines in this section yet.</li>
									{/each}
								</ul>

								<!-- Pre-filled suggestions from the sublocation -->
								{#if isAdmin && sec.sublocation_id}
									{@const secPh = phByLoc.get(sec.sublocation_id) ?? []}
									{@const secSlots = slotsByLoc.get(sec.sublocation_id) ?? []}
									{@const secSeals = sealableChildren.get(sec.sublocation_id) ?? []}
									{@const secSlotIds = new Set(secLines.filter((l) => l.line_type === 'slot').map((l) => l.slot_id ?? '').filter(Boolean))}
									{@const secSealIds = new Set(secLines.filter((l) => l.line_type === 'seal').map((l) => l.sealable_location_id ?? '').filter(Boolean))}
									{@const secPresentLabels = new Set(secLines.filter((l) => l.line_type === 'present').map((l) => l.label))}
									{#if secPh.length || secSlots.length || secSeals.length}
										<details class="mt-2 text-xs" data-testid="section-suggestions-{sec.id}">
											<summary class="cursor-pointer text-zinc-500 hover:underline">
												Suggested lines from {secSub?.name} (click to save)
											</summary>
											<ul class="mt-2 space-y-2">
												{#each secPh as ph (ph.id)}
													{@const phItem = itemById.get(ph.item_id)}
													{@const phLabel = (phItem?.name ?? '?') + ` (${ph.expected_quantity} expected)`}
													{#if !secPresentLabels.has(phLabel)}
														<li class="flex items-center gap-2">
															<span class="text-zinc-500">suggested: present</span>
															<span>{phLabel}</span>
															<form method="POST" action="?/addLine" class="ml-auto flex items-center gap-1">
																<input type="hidden" name="templateId" value={tpl.id} />
																<input type="hidden" name="sectionId" value={sec.id} />
																<input type="hidden" name="lineType" value="present" />
																<input type="hidden" name="lineLabel" value={phLabel} />
																<button type="submit" class="text-blue-600 hover:underline">save</button>
															</form>
														</li>
													{/if}
												{/each}
												{#each secSlots as sl (sl.id)}
													{#if !secSlotIds.has(sl.id)}
														{@const slLabel = sl.expected_quantity + ' in slot (' + sl.current_item + ')'}
														<li class="flex items-center gap-2">
															<span class="text-zinc-500">suggested: slot</span>
															<span>{slLabel}</span>
															<form method="POST" action="?/addLine" class="ml-auto flex items-center gap-1">
																<input type="hidden" name="templateId" value={tpl.id} />
																<input type="hidden" name="sectionId" value={sec.id} />
																<input type="hidden" name="lineType" value="slot" />
																<input type="hidden" name="lineLabel" value={slLabel} />
																<input type="hidden" name="slotId" value={sl.id} />
																<button type="submit" class="text-blue-600 hover:underline">save</button>
															</form>
														</li>
													{/if}
												{/each}
												{#each secSeals as sc (sc.id)}
													{#if !secSealIds.has(sc.id)}
														<li class="flex items-center gap-2">
															<span class="text-zinc-500">suggested: seal</span>
															<span>{sc.name}</span>
															<form method="POST" action="?/addLine" class="ml-auto flex items-center gap-1">
																<input type="hidden" name="templateId" value={tpl.id} />
																<input type="hidden" name="sectionId" value={sec.id} />
																<input type="hidden" name="lineType" value="seal" />
																<input type="hidden" name="lineLabel" value={sc.name} />
																<input type="hidden" name="sealableLocationId" value={sc.id} />
																<button type="submit" class="text-blue-600 hover:underline">save</button>
															</form>
														</li>
													{/if}
												{/each}
											</ul>
										</details>
									{/if}
								{/if}

								<!-- Add a line manually -->
								{#if isAdmin}
									<form method="POST" action="?/addLine" class="mt-2 flex flex-wrap items-center gap-2" data-testid="add-line-form-{sec.id}">
										<input type="hidden" name="templateId" value={tpl.id} />
										<input type="hidden" name="sectionId" value={sec.id} />
										<input name="lineLabel" required placeholder="Label" autocomplete="off" class="w-32 rounded border border-zinc-300 px-2 py-1" />
										<select name="lineType" class="rounded border border-zinc-300 px-2 py-1">
											<option value="present">present</option>
											<option value="slot">slot</option>
											<option value="number">number</option>
											<option value="seal">seal</option>
											<option value="verify_contents">verify_contents</option>
										</select>
										<input name="amberBelow" type="number" placeholder="Amber below" class="w-24 rounded border border-zinc-300 px-2 py-1" />
										<input name="redBelow" type="number" placeholder="Red below" class="w-24 rounded border border-zinc-300 px-2 py-1" />
										<select name="slotId" class="rounded border border-zinc-300 px-2 py-1">
											<option value="">— no slot —</option>
											{#each slots as sl (sl.id)}
												<option value={sl.id}>slot</option>
											{/each}
										</select>
										<select name="sealableLocationId" class="rounded border border-zinc-300 px-2 py-1">
											<option value="">— no seal —</option>
											{#each locations as loc (loc.id)}
												{#if loc.sealable}
													<option value={loc.id}>{loc.name}</option>
													{/if}
											{/each}
										</select>
										<button type="submit" class="text-blue-600 hover:underline">Add line</button>
									</form>
								{/if}
							</div>
							{/each}

						<!-- Add a section (admin) -->
						{#if isAdmin}
							<form method="POST" action="?/addSection" class="mt-3 flex flex-wrap items-center gap-2" data-testid="add-section-form">
								<input type="hidden" name="templateId" value={tpl.id} />
								<select name="sublocationId" class="rounded border border-zinc-300 px-2 py-1">
									<option value="">— sublocation —</option>
									{#each sublocationOptions as opt (opt.value)}
										<option value={opt.value}>{opt.label}</option>
									{/each}
								</select>
								<input name="categoryScope" placeholder="…or category scope" autocomplete="off" class="w-48 rounded border border-zinc-300 px-2 py-1" />
								<button type="submit" class="text-blue-600 hover:underline">Add section</button>
							</form>
						{/if}
						</div>
				</div>
			{/each}
		</div>
	</section>
</div>
