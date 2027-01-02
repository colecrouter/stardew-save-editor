import type { BuildingText } from "../building-text.svelte.ts";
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
export function buildingTextFor(catalog: BuildingText | undefined) {
	function buildingName(key: string) {
		if (key === /* @wc-ignore */ "Farmhouse") return labels.farmhouse;
		return lookup(catalog?.buildings, key, key);
	}
	function animalType(key: string) {
		return lookup(catalog?.animals, key, key);
	}
	function buildingDescription(key: string, fallback: string) {
		if (key === /* @wc-ignore */ "Farmhouse" && fallback === key)
			return labels.farmhouse;
		return lookup(catalog?.descriptions, key, fallback);
	}

	return { buildingName, animalType, buildingDescription };
}
