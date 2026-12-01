<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutServerData } from './$types';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
	type M = { user_id: string; username: string; role: string; active: boolean };
	const me = $derived((data as LayoutServerData & { me: M | null }).me);
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if me}
	<header class="flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-3 text-sm">
		<a href="/home" class="font-semibold text-zinc-900">rigcheck</a>
		<nav class="flex items-center gap-4 text-zinc-600">
			<a href="/home">Home</a>
			<a href="/locations">Locations</a>
			<a href="/items">Items</a>
			<a href="/inventory">Inventory</a>
			<a href="/checks">Checks</a>
			<a href="/account">My account</a>
			{#if me.role === 'admin' && me.active}
				<a href="/users">Users</a>
			{/if}
			<span>{me.username} · {me.role}</span>
		</nav>
	</header>
{/if}

<main class="min-h-[70vh]">
	{@render children()}
</main>
