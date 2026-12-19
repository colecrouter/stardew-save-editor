<script lang="ts">
	import StudyAlert from "../../ui/kit/StudyAlert.svelte";
	import { itemMetadataResource } from "../inventory/item-metadata.ts";
	import {
		appearanceLayers,
		type PreviewFarmer,
	} from "./appearance-preview.ts";
	import AppearancePreview from "./AppearancePreview.svelte";
	import { farmerAppearanceResource } from "./farmer-appearance.ts";

	let { farmer }: { farmer: PreviewFarmer } = $props();
	// Start both catalogs together when the portrait mounts. Farmer changes
	// reuse the resolved catalogs, and a new mount can retry a failed request.
	const catalogs = Promise.all([
		itemMetadataResource.promise,
		farmerAppearanceResource.promise,
	]);
</script>

{#await catalogs}
	<p role="status">Loading farmer preview…</p>
{:then [items, appearance]}
	<AppearancePreview preview={appearanceLayers(farmer, items, appearance)} />
{:catch}
	<StudyAlert
		tone="danger"
		live="assertive"
		compact
	>
		<p>Farmer preview could not be loaded.</p>
	</StudyAlert>
{/await}
