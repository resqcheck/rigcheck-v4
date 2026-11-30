<script lang="ts">
	import type { PageProps, ActionData } from './$types';
	import { ROLE_OPTIONS, type Role } from '#lib/auth-helpers';
	import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from '$app/env/public';

	let { form, data }: PageProps = $props();
	// The reset box stays on screen until the admin dismisses it (or navigates).
	let dismissed = $state(false);
	// The self password-change form under the admin's own row. Collapsed
	// by default; stays open on an error flash, collapses after success.
	let selfChangeOpen = $state(false);
	// "Generate" fills the optional password field with a short readable
	// value, e.g. maple-river-stone-42. Left empty = server generates one.
	const generatePw = async () => {
		const { generateShortReadablePassword } = await import('#lib/actions/users');
		const formEl = document.querySelector<HTMLFormElement>('form[action*="resetPassword"]:not(form[action*="rowResetPassword"])');
		const el = formEl?.querySelector<HTMLInputElement>('input[name="newPassword"]');
		if (el) el.value = generateShortReadablePassword();
	};

	type M = { org_id: string; user_id: string; username: string; display_name: string; role: Role; active: boolean };
	type O = { id: string; name: string; code: string };
	const members = data.members as M[];
	const me = data.me as M;
	const org = data.org as O;
	type Flash = { kind: 'ok' | 'error'; message: string; temporaryPassword?: string };
	const flash: Flash | null = (form as ActionData | null)?.flash ?? null;
	const search = typeof location !== 'undefined' ? location.search : '';
	const tempPassword = search ? new URLSearchParams(search).get('tempPassword') : null;

	const onRoleChange = (e: Event) => {
		const formEl = (e.target as HTMLSelectElement).closest('form');
		if (formEl) formEl.requestSubmit();
	};

	// The agency must keep at least one active admin. Disable deactivation
	// of the last remaining active admin so the org is never left adminless.
	const isLastActiveAdmin = $derived(
		members.filter((m2) => m2.role === 'admin' && m2.active).length <= 1
	);
</script>

<div class="mx-auto mt-10 max-w-4xl px-4">
	<div class="flex items-baseline justify-between">
		<h1 class="text-2xl font-semibold">Users</h1>
		<span class="text-sm text-zinc-500">{org?.name}</span>
	</div>

	{#if flash}
		<div class="mt-4 rounded border p-3 text-sm {flash.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}">
			{flash.message}
			{#if flash.temporaryPassword}
				<div class="mt-1">Temporary password: <code class="font-mono">{flash.temporaryPassword}</code></div>
			{/if}
		</div>
	{/if}

	{#if tempPassword && !dismissed}
		<div class="mt-4 rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-700">
			<strong>New password</strong>
			<button type="button" class="float-right text-xs underline" onclick={() => { dismissed = true; }}>Dismiss</button>
			<div class="mt-2 flex items-center gap-2 rounded bg-white p-2">
				<code class="font-mono">{tempPassword}</code>
				<button
					type="button"
					class="text-xs text-blue-700 underline"
					onclick={() => navigator.clipboard?.writeText(tempPassword)}
				>
					Copy
				</button>
			</div>
			<p class="mt-1 text-xs">Give it to the user; it works on their next sign-in.</p>
		</div>
	{/if}

	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<h2 class="text-lg font-medium">Add a user</h2>
		<form method="POST" action="?/create" class="mt-4 grid grid-cols-2 gap-4 text-sm">
			<label class="block">
				<span class="text-zinc-600">Username</span>
				<input name="username" required autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
			</label>
			<label class="block">
				<span class="text-zinc-600">Display name</span>
				<input name="displayName" required class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
			</label>
			<label class="block">
				<span class="text-zinc-600">Password</span>
				<input name="password" type="password" required minlength="6" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
			</label>
			<label class="block">
				<span class="text-zinc-600">Role</span>
				<select name="role" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2">
					{#each ROLE_OPTIONS as r}
						<option value={r}>{r}</option>
					{/each}
				</select>
			</label>
			<div class="col-span-2">
				<button type="submit" class="rounded bg-zinc-900 px-4 py-2 font-medium text-white">Create user</button>
			</div>
		</form>
	</section>

	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
	</section>

	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<h2 class="text-lg font-medium">Reset a password</h2>
		<p class="mt-1 text-sm text-zinc-600">
			Pick a member, optionally type a new password or press Generate for a short readable one
			(e.g. maple-river-stone-42). Leave it blank to have the server generate one.
		</p>
		<form method="POST" action="?/resetPassword" class="mt-4 grid grid-cols-2 gap-4 text-sm">
			<label class="block">
				<span class="text-zinc-600">Member</span>
				<select name="targetUserId" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2">
					{#each members as m (m.user_id)}
						{#if m.user_id !== me.user_id}
							<option value={m.user_id}>{m.username}</option>
						{/if}
					{/each}
				</select>
			</label>
			<label class="block">
				<span class="text-zinc-600">New password (optional)</span>
				<div class="mt-1 flex items-center gap-2">
					<input name="newPassword" minlength="6" class="w-full rounded border border-zinc-300 px-3 py-2" />
					<button type="button" class="rounded border px-3 py-2 text-xs" onclick={generatePw}>Generate</button>
				</div>
			</label>
			<div class="col-span-2">
				<button type="submit" class="rounded bg-zinc-900 px-4 py-2 font-medium text-white">Reset password</button>
			</div>
		</form>
	</section>

	<section class="mt-6 rounded-lg border border-zinc-200 bg-white p-5">
		<h2 class="text-lg font-medium">Members</h2>
		<table class="mt-4 w-full text-sm">
			<thead>
				<tr class="border-b border-zinc-200 text-left text-zinc-500">
					<th class="py-2">User</th>
					<th class="py-2">Role</th>
					<th class="py-2">Status</th>
					<th class="py-2 text-right">Actions</th>
				</tr>
			</thead>
			<tbody>
				{#each members as m (m.user_id)}
					<tr class="border-b border-zinc-100">
						<td class="py-3">
							<div class="font-medium">{m.display_name}</div>
							<div class="text-xs text-zinc-500">{m.username}</div>
						</td>
						<td class="py-3">
							<form method="POST" action="?/changeRole">
								<input type="hidden" name="targetUserId" value={m.user_id} />
								<select name="newRole" class="rounded border border-zinc-300 px-2 py-1" onchange={onRoleChange} disabled={m.user_id === me.user_id || (isLastActiveAdmin && m.role === 'admin' && m.active)}>
									{#each ROLE_OPTIONS as r}
										<option value={r} selected={r === m.role}>{r}</option>
									{/each}
								</select>
							</form>
						</td>
						<td class="py-3">
							<span class="rounded px-2 py-0.5 text-xs {m.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}">
								{m.active ? 'active' : 'deactivated'}
							</span>
						</td>
						<td class="py-3 text-right">
							<div class="space-x-3">
								{#if m.user_id === me.user_id}
									<!-- Self change: the admin's own row uses the
										changeOwnPassword flow, never the admin reset. -->
									<button
										type="button"
										class="text-blue-600 hover:underline"
										aria-expanded={selfChangeOpen}
										onclick={() => { selfChangeOpen = !selfChangeOpen; }}
										>
											Change my password
										</button>
										{:else}
										<form method="POST" action="?/rowResetPassword" class="inline">
											<input type="hidden" name="targetUserId" value={m.user_id} />
											<button type="submit" class="text-blue-600 hover:underline">Reset password</button>
										</form>
										{/if}
								{#if m.active}
								{#if isLastActiveAdmin && m.role === 'admin' && m.active}
									<button type="button" disabled class="text-zinc-400 cursor-not-allowed" title="The agency must keep at least one active admin. Add another admin before deactivating.">Deactivate</button>
									{:else}
										<form method="POST" action="?/deactivate" class="inline">
											<input type="hidden" name="targetUserId" value={m.user_id} />
											<button type="submit" class="text-red-600 hover:underline">Deactivate</button>
										</form>
									{/if}
								{:else}
									<form method="POST" action="?/reactivate" class="inline">
										<input type="hidden" name="targetUserId" value={m.user_id} />
										<button type="submit" class="text-blue-600 hover:underline">Reactivate</button>
									</form>
								{/if}
							</div>
					</td>
								</tr>
								{#if m.user_id === me.user_id}
									<tr class="border-b border-zinc-100 bg-zinc-50">
										<td class="py-3" colspan="4">
											{#if selfChangeOpen || (flash && flash.kind === 'error')}
												<form method="POST" action="?/changeOwn" class="mt-2 grid max-w-xl gap-3 text-sm">
													<label class="block">
														<span class="text-zinc-600">Current password</span>
														<input name="currentPassword" type="password" required autocomplete="current-password" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
													</label>
													<label class="block">
														<span class="text-zinc-600">New password</span>
														<input name="newPassword" type="password" required minlength="6" autocomplete="new-password" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
													</label>
													<label class="block">
														<span class="text-zinc-600">Confirm new password</span>
														<input name="confirm" type="password" required minlength="6" autocomplete="new-password" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
													</label>
													<div class="flex gap-3 self-start">
														<button type="submit" class="rounded bg-zinc-900 px-4 py-2 font-medium text-white">Save</button>
														<button type="button" class="rounded border border-zinc-300 px-4 py-2 text-zinc-600" onclick={() => { selfChangeOpen = false; }}>Cancel</button>
													</div>
												</form>
												{/if}
											</td>
										</tr>
										{/if}
			{/each}
		</tbody>
		</table>
	</section>
</div>
