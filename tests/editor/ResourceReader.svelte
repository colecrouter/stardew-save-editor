<script lang="ts">
	import {
		getResources,
		type Resources,
	} from "$lib/editor/resources.svelte.ts";
	import { getHistoryLabels } from "$lib/editor/review/history-label.ts";

	// Compare the inherited owner and request with the parent's actual references.
	let { parent }: { parent: Resources } = $props();
	const resources = getResources();
	const history = getHistoryLabels();
	// The saved prefix is a game ID. Only its translated location should change.
	const entry = {
		label: "Organize",
		annotations: [
			{
				description: {
					kind: "inventory-organize",
					owner: {
						name: "Beach - Supplies",
						address: { parts: [{ id: "Beach" }], name: "Supplies", tile: "" },
						storage: { source: "chest" },
					},
				},
			},
		],
	} as const;

	const bundles = $derived(await resources.bundleNames);
	const names = $derived(await resources.inventoryNames);
	const materials = $derived(await resources.materials);
	const catalog = $derived(await resources.itemDescriptions);
</script>

<output
	data-shared={resources === parent &&
		resources.bundleNames === parent.bundleNames &&
		resources.itemNames === parent.itemNames &&
		resources.itemDescriptions === parent.itemDescriptions}
	>{catalog.get("Object\t388\tWood")}</output
>

<span>{names.items["Object\t388\tWood"]}</span>
<span>{names.places["Beach"]}</span>

<span>{bundles["Spring Foraging"] ?? "Spring Foraging"}</span>

<span>Palette: {materials.get("(O)388")}</span>

<strong>{await history.historyLabel(entry)}</strong>
