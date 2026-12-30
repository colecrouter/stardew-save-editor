import { fromStore } from "svelte/store";

import { frenchTable } from "$lib/i18n/resources.svelte.ts";
import type buildingText from "$resources/building-text-fr";

// Saved building and animal types remain usable without the optional export.
const buildingTextResource = frenchTable<typeof buildingText | undefined>(
	async () => (await import("$resources/building-text-fr")).default,
	undefined,
);

// Unknown and modded keys, including names inherited from Object, must
// remain visible verbatim. These labels never become command arguments.
function lookup(
	table: Readonly<Record<string, string>> | undefined,
	key: string,
	fallback: string,
) {
	return table && Object.hasOwn(table, key)
		? (table[key] ?? fallback)
		: fallback;
}
// Data/Buildings uses a literal English name for the farmhouse in both
// fields. Use the editor's existing translation for this one vanilla key.
const labels = $derived({ farmhouse: "Farmhouse" });
// Panels capture the nearest resource scope. History and diagnostics run
// outside component initialization and share the application view.
export function useBuildingText() {
	return buildingLabels(buildingTextResource.use());
}

function buildingLabels(source: typeof buildingTextResource.app) {
	const catalog = fromStore(source);
	function buildingName(key: string) {
		if (key === /* @wc-ignore */ "Farmhouse") return labels.farmhouse;
		return lookup(catalog.current?.buildings, key, key);
	}
	function animalType(key: string) {
		return lookup(catalog.current?.animals, key, key);
	}
	function buildingDescription(key: string, fallback: string) {
		if (key === /* @wc-ignore */ "Farmhouse" && fallback === key)
			return labels.farmhouse;
		return lookup(catalog.current?.descriptions, key, fallback);
	}

	return { buildingName, animalType, buildingDescription };
}

export const { buildingName, animalType } = buildingLabels(
	buildingTextResource.app,
);
