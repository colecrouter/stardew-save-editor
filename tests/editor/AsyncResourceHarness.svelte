<script lang="ts">
	import { untrack } from "svelte";
	import type { Readable } from "svelte/store";

	import { useItemDescriptions } from "$lib/editor/inventory/item-descriptions.svelte.ts";
	import { itemNames } from "$lib/editor/inventory/item-names.ts";
	import { locationNames } from "$lib/editor/locations/location-names.ts";
	import type { EditorLocale } from "$lib/i18n/languages.ts";
	import { provideResources } from "$lib/i18n/resources.svelte.ts";

	let { language }: { language: Readable<EditorLocale> } = $props();
	// Each mount supplies a stable store, just like the client layout.
	provideResources(untrack(() => language));
	const items = itemNames.use();
	const places = locationNames.use();
	const descriptions = useItemDescriptions();
	const catalog = $derived(await descriptions.promise);
</script>

<output>{catalog.get("Object\t388\tWood")}</output>

<span>{$items["Object\t388\tWood"]}</span>
<span>{$places["Beach"]}</span>
