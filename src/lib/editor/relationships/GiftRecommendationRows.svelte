<script
	module
	lang="ts"
>
	import type { ItemMetadata } from "../inventory/item-metadata.ts";
	import type { GiftTastes } from "./gift-tastes.ts";

	export type GiftGuidance = [ItemMetadata, GiftTastes];
</script>

<script lang="ts">
	import { type Snippet, untrack } from "svelte";

	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import { itemMetadataResource } from "../inventory/item-metadata.ts";
	import { giftTastesResource } from "./gift-tastes.ts";

	let { children }: { children: Snippet<[GiftGuidance | undefined]> } =
		$props();
	// Keep the saved controls mounted while the shared request supplies
	// optional gift art. One live region reports the result for the list.
	let result = $state.raw<GiftGuidance | "loading" | "failed">("loading");

	$effect(() => {
		// Reading the retry rune registers the dependency even though its value is discarded.
		void itemMetadataResource.retries;
		// A successful list already has its catalog. Retry failed or pending
		// loads in place, ignoring settlements from a replaced or closed list.
		if (typeof untrack(() => result) !== "string") return;
		result = "loading";
		let current = true;
		void Promise.all([
			itemMetadataResource.promise,
			giftTastesResource.promise,
		]).then(
			(guidance) => {
				if (current) result = guidance;
			},
			() => {
				if (current) result = "failed";
			},
		);
		return () => {
			current = false;
		};
	});
</script>

{#if result === "loading"}
	<p role="status">Loading gift recommendations…</p>
{:else if result === "failed"}
	<StudyAlert
		tone="warning"
		live="polite"
		compact
	>
		<p>Gift recommendations could not be loaded.</p>
	</StudyAlert>
{/if}

{@render children(typeof result === "string" ? undefined : result)}
