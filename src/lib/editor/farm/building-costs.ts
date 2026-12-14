import buildings from "$generated/buildings.json";

import { guidanceItem } from "../inventory/item-guidance.ts";
import type { ItemMetadata } from "../inventory/item-metadata.svelte.ts";
import { immutableView } from "../session/immutable-view.ts";

// Definitions are safe to index during module loading. Resolve their drawings
// only when requested: item presentation also imports building/domain code, so
// eagerly calling it here would observe partially initialized modules.
const definitions = new Map(
	buildings.map((building) => [building.name, building]),
);
function describe(building: (typeof buildings)[number], catalog: ItemMetadata) {
	// Editor upgrades never spend this descriptive in-game gold/material list.
	return immutableView({
		gold: "buildCost" in building ? building.buildCost : undefined,
		materials:
			"buildMaterials" in building
				? building.buildMaterials.map((material) => ({
						...guidanceItem(material.item, catalog),
						amount: material.amount,
					}))
				: [],
	});
}
const caches = new WeakMap<
	ItemMetadata,
	Map<string, ReturnType<typeof describe>>
>();
/** Unknown/modded buildings have no invented construction price. */
export function buildingConstructionCost(name: string, catalog: ItemMetadata) {
	const building = definitions.get(name);
	if (!building) return;
	// The same building can have different presentation in another catalog.
	let cache = caches.get(catalog);
	if (!cache) {
		cache = new Map();
		caches.set(catalog, cache);
	}
	const existing = cache.get(name);
	if (existing) return existing;
	const result = describe(building, catalog);
	cache.set(name, result);
	return result;
}
