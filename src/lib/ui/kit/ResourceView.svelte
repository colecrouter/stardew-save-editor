<script
	lang="ts"
	generics="T"
>
	import type { Snippet } from "svelte";

	let {
		request,
		loading,
		ready,
		rejected,
	}: {
		request: Promise<T>;
		loading?: Snippet;
		ready?: Snippet<[T]>;
		rejected?: Snippet;
	} = $props();

	// Only a rejected request should trigger the resource fallback. Let
	// rendering errors reach the surrounding application error boundary.
	async function resolveRequest(promise: Promise<T>) {
		try {
			return { ok: true, value: await promise } as const;
		} catch (error) {
			if (!rejected) throw error;
			return { ok: false } as const;
		}
	}
</script>

<!-- A replacement request owns a new pending state. Discard the previous
     result even if its promise settles after a retry or a language change. -->
{#key request}
	<svelte:boundary>
		{#snippet pending()}
			{@render loading?.()}
		{/snippet}

		{const result = $derived(await resolveRequest(request))}
		{#if result.ok}
			{@render ready?.(result.value)}
		{:else}
			{@render rejected?.()}
		{/if}
	</svelte:boundary>
{/key}
