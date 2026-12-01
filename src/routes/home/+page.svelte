<script lang="ts">
	import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from '$app/env/public';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	type M = { org_id: string; user_id: string; username: string; display_name: string; role: string; active: boolean };
	type O = { id: string; name: string; code: string };
	const me = $derived(data.me as M);
	const org = $derived(data.org as O);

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
		<a href="/locations" class="text-blue-600 hover:underline">Locations</a>
		<a href="/checks" class="text-blue-600 hover:underline">Checks</a>
		{#if me.role === 'admin' && me.active}
			<a href="/users" class="text-blue-600 hover:underline">Users</a>
		{/if}
		<button onclick={signOut} class="text-zinc-600 hover:text-zinc-900">Log out</button>
	</nav>
</div>
