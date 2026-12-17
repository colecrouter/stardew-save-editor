<script
	module
	lang="ts"
>
	import type { ItemMetadata } from "../inventory/item-metadata.ts";
	import type { GiftTastes } from "./gift-tastes.ts";

	export type GiftGuidance = [ItemMetadata, GiftTastes];
</script>

<script lang="ts">
	import type { Snippet } from "svelte";

	import { itemMetadataResource } from "../inventory/item-metadata.ts";
	import { giftTastesResource } from "./gift-tastes.ts";

	let { children }: { children: Snippet<[GiftGuidance | undefined]> } =
		$props();
	// Keep the saved controls mounted while the shared request supplies
	// optional gift art. One live region reports the result for the list.
	let result = $state.raw<GiftGuidance | "loading" | "failed">("loading");
	void Promise.all([
		itemMetadataResource.promise,
		giftTastesResource.promise,
	]).then(
		(guidance) => {
			result = guidance;
		},
		() => {
			result = "failed";
		},
	);
</script>

{#if result === "loading"}
	<p role="status">Loading gift recommendations…</p>
{:else if result === "failed"}
	<p role="status">Gift recommendations could not be loaded.</p>
{/if}

{@render children(typeof result === "string" ? undefined : result)}
