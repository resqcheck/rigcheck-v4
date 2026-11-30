<script lang="ts">
	import type { PageProps, ActionData } from './$types';
	let { form }: PageProps = $props();
	const errors: string[] = $derived((form as ActionData | null)?.errors ?? []);
</script>

<div class="mx-auto mt-16 max-w-md">
	<h1 class="text-2xl font-semibold">Create an agency</h1>
	<p class="mt-2 text-sm text-zinc-600">The first user becomes the agency admin.</p>

	{#if errors.length}
		<div class="mt-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">
			<ul class="list-inside list-disc">
				{#each errors as e}
					<li>{e}</li>
				{/each}
			</ul>
		</div>
	{/if}

	<form method="POST" class="mt-6 space-y-4 text-sm">
		<label class="block">
			<span class="font-medium">Agency name</span>
			<input name="name" required class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
		</label>
		<label class="block">
			<span class="font-medium">Agency code</span>
			<span class="text-xs text-zinc-500">short and unique, e.g. fda</span>
			<input name="code" required class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
		</label>
		<label class="block">
			<span class="font-medium">Admin username</span>
			<input name="username" required class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
		</label>
		<label class="block">
			<span class="font-medium">Display name</span>
			<input name="displayName" required class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
		</label>
		<label class="block">
			<span class="font-medium">Password</span>
			<input name="password" type="password" required minlength="6" class="mt-1 w-full rounded border border-zinc-300 px-3 py-2" />
		</label>
		<button type="submit" class="w-full rounded bg-zinc-900 px-4 py-2 font-medium text-white">Create agency</button>
	</form>

	<p class="mt-4 text-sm text-zinc-600">Already have an agency? <a class="text-blue-600 hover:underline" href="/login">Sign in</a></p>
</div>
