<script lang="ts">
	import type { PageProps, ActionData } from './$types';
	let { form }: PageProps = $props();
	const error = $derived(((form as ActionData | null)?.error ?? null) as string | null);
</script>

<div class="mx-auto mt-16 max-w-md">
	<h1 class="text-2xl font-semibold">Sign in</h1>

	{#if error}
		<div class="mt-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
	{/if}

	<form method="POST" class="mt-6 space-y-4 text-sm">
		<label class="block">
			<span class="font-medium">Agency code</span>
			<input name="agencyCode" required autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
		</label>
		<label class="block">
			<span class="font-medium">Username</span>
			<input name="username" required autocomplete="off" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
		</label>
		<label class="block">
			<span class="font-medium">Password</span>
			<input name="password" type="password" required class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
		</label>
		<button type="submit" class="w-full rounded bg-zinc-900 px-4 py-2 font-medium text-white">Sign in</button>
	</form>

	<p class="mt-4 text-sm text-zinc-600">New agency? <a class="text-blue-600 hover:underline" href="/signup">Create one</a></p>
</div>
