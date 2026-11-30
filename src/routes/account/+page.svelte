<script lang="ts">
	import type { ActionData, PageProps } from './$types';

	let { data, form }: PageProps = $props();
	type M = { org_id: string; user_id: string; username: string; display_name: string; role: string; active: boolean };
	type O = { id: string; name: string; code: string };
	const me = $derived(data.me as M);
	const org = $derived(data.org as O);
	type Flash = { kind: 'ok' | 'error'; message: string };
	const flash = $derived(((form as ActionData | null)?.flash ?? null) as Flash | null);
</script>

<div class="mx-auto mt-16 max-w-xl rounded-lg border border-zinc-200 bg-white p-8 shadow-sm">
	<h1 class="text-2xl font-semibold">My account</h1>
	<p class="mt-2 text-zinc-600">
		Signed in as <strong>{me?.display_name}</strong> ({me?.username}) — {org?.name ?? '…'}
	</p>

	<section class="mt-8">
		{#if flash}
			<div class="rounded border p-3 text-sm {flash.kind === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}">
				{flash.message}
			</div>
		{/if}
		<h2 class="mt-6 text-lg font-medium">Change password</h2>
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
			</div>
		</form>
	</section>
</div>
