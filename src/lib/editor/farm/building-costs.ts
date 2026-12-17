import { guidanceItem } from "../inventory/item-guidance.ts";
import type { ItemMetadata } from "../inventory/item-metadata.ts";
import { immutableView } from "../session/immutable-view.ts";
import type { BuildingGuidance } from "./building-guidance.ts";

/** Prices are reference only. Material names and quantities work before art loads. */
export function buildingConstructionCost(
	building: BuildingGuidance,
	catalog?: ItemMetadata,
) {
	return immutableView({
		gold: building.buildCost,
		materials: building.buildMaterials.map(({ item, amount }) => ({
			...(catalog
				? guidanceItem(item, catalog)
				: { name: item, visual: undefined }),
			amount,
		})),
	});
}
