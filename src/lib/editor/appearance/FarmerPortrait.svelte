<script lang="ts">
	import { itemMetadataResource } from "../inventory/item-metadata.svelte.ts";
	import {
		appearanceLayers,
		type PreviewFarmer,
	} from "./appearance-preview.ts";
	import AppearancePreview from "./AppearancePreview.svelte";
	import { farmerAppearanceResource } from "./farmer-appearance.svelte.ts";

	let { farmer }: { farmer: PreviewFarmer } = $props();
	// Resolve both inputs in parallel. A new farmer reuses the same catalogs,
	// and a replacement catalog promise re-renders the current farmer.
	const catalogs = $derived(
		Promise.all([
			itemMetadataResource.promise,
			farmerAppearanceResource.promise,
		]),
	);
</script>

{#await catalogs}
	<p role="status">Loading farmer preview…</p>
{:then [items, appearance]}
	<AppearancePreview preview={appearanceLayers(farmer, items, appearance)} />
{:catch}
	<p role="alert">Farmer preview could not be loaded.</p>
{/await}
