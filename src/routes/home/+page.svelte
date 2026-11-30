<script lang="ts">
	import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from '$app/env/public';
	import type { ActionData, PageProps } from './$types';

	let { data, form }: PageProps = $props();
	type M = { org_id: string; user_id: string; username: string; display_name: string; role: string; active: boolean };
	type O = { id: string; name: string; code: string };
	const me = data.me as M;
	const org = data.org as O;
	type Flash = { kind: 'ok' | 'error'; message: string };
	const flash: Flash | null = (form as ActionData | null)?.flash ?? null;
	// Collapsed by default; opens on click. Stays open on an error flash so
	// the fields can be re-entered; collapses again after a successful change.
	let selfChangeOpen = $state(false);

	const signOut = async () => {
		const { createClient } = await import('@supabase/supabase-js');
		const s = createClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, {
			auth: { persistSession: false }
		});
		await s.auth.signOut();
		document.cookie = 'sb-access-token=; Path=/; max-age=0';
		window.location.href = '/login';
	};
</script>

<div class="mx-auto mt-16 max-w-xl rounded-lg border border-zinc-200 bg-white p-8 shadow-sm">
	<h1 class="text-2xl font-semibold">{org?.name ?? '…'}</h1>
	<p class="mt-2 text-zinc-600">
		Signed in as <strong>{me?.display_name}</strong> ({me?.username}) — {me?.role}
	</p>
	<nav class="mt-4 flex items-center gap-4 text-sm">
		<a href="/users" class="text-blue-600 hover:underline">Users</a>
		<button onclick={signOut} class="text-zinc-600 hover:text-zinc-900">Log out</button>
	</nav>

	<section class="mt-8">
		{#if flash}
			<div class="rounded border p-3 text-sm {flash.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}">
				{flash.message}
			</div>
		{/if}
		{#if selfChangeOpen || flash?.kind === 'error'}
			<form method="POST" action="?/changePassword" class="mt-3 grid gap-3 text-sm">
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
				<div class="flex gap-3">
					<button type="submit" class="self-start rounded bg-zinc-900 px-4 py-2 font-medium text-white">Save</button>
					<button type="button" class="self-start rounded border border-zinc-300 px-4 py-2 text-zinc-600" onclick={() => { selfChangeOpen = false; }}>Cancel</button>
				</div>
			</form>
		{:else}
			<button
				type="button"
				class="mt-3 text-blue-600 hover:underline"
				aria-expanded={selfChangeOpen}
				onclick={() => { selfChangeOpen = true; }}
			>
				Change my password
			</button>
		{/if}
	</section>
</div>
