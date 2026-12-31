import { buildingLabel } from "../../farm/i18n/building-labels.svelte.ts";
import { displayItemName } from "../../inventory/item-names.svelte.ts";
import { flooringMaterialName } from "../flooring.ts";
import type { FarmMoveMember } from "../group-move.ts";
import type { LocationInspection } from "../inspection.ts";
import type { TerrainCaption } from "../map-comparison.ts";
import { locationLabel } from "./labels.svelte.ts";
import { floorLabel } from "./materials.svelte.ts";

// Translate generated names only. A saved name can match an English
// placeholder or contain the separator used between nested locations.
const missing = $derived({
	location: "Unknown location",
	interior: "Unknown interior",
	unnamed: "Unnamed location",
});
type Names = Readonly<Record<string, string>>;
export function inspectionLocationLabel(
	row: LocationInspection,
	places: Names,
) {
	return row.parts
		.map((part) => {
			if ("missing" in part) return missing[part.missing];
			if ("custom" in part) return part.custom;
			return locationLabel(part.id, places);
		})
		.join(" / ");
}

type MarkerItem =
	| LocationInspection["objects"][number]
	| NonNullable<LocationInspection["furniture"]>[number];
export function inspectionItemLabel(item: MarkerItem, names: Names) {
	switch (item.nameFallback) {
		case "unknown":
			return "Unknown object";
		case "unnamed":
			return "Unnamed object";
		case "furniture":
			return /* @wc-context: Single unnamed piece of furniture */ "Furniture";
		case undefined:
			return displayItemName(item, names);
	}
}

// The same sheet IDs identify the options in Ground and the saved map art.
export function clumpLabel(id: string) {
	switch (id) {
		case "600":
			return "Large Stump";
		case "602":
			return "Large Log";
		case "672":
			return "Boulder";
		default:
			return "Large obstacle";
	}
}

export function terrainLabel(marker: TerrainCaption) {
	switch (marker.kind) {
		case "flooring": {
			if (marker.material === undefined) return "Flooring";
			const fallback = flooringMaterialName(marker.material);
			return fallback === undefined
				? `Flooring (material ${marker.material})`
				: floorLabel(marker.material, fallback);
		}
		case "soil":
			return marker.planted === true ? "Planted soil" : "Tilled soil";
		case "grass":
			return marker.cosmetic === true ? "Cosmetic plant" : "Grass";
		case "tree":
			return marker.tapped === true ? "Tapped tree" : "Wild tree";
		case "fruit-tree":
			return "Fruit tree";
		case "bush":
			return "Bush";
		case "clump":
			return clumpLabel(String(marker.clumpSprite));
		case "giant-crop":
			return "Giant crop";
		case "unknown":
			return "Unknown terrain";
	}
}

// Transfer members retain collection indices. Resolve the saved marker
// instead of guessing from its English command label or overlapping tiles.
export function memberLabel(
	member: FarmMoveMember,
	location: LocationInspection,
	names: Names,
	buildingName: (key: string) => string = (key) => key,
) {
	const { index, kind } = member;
	if (kind === "building") {
		const building = location.buildings?.find((row) => row.index === index);
		return building ? buildingLabel(building, buildingName) : member.name;
	}
	if (kind === "object" || kind === "furniture") {
		const item =
			kind === "object"
				? location.objects[index]
				: location.furniture?.find((row) => row.index === index);
		return item ? inspectionItemLabel(item, names) : member.name;
	}
	const collection =
		kind === "large-terrain" ? "bush" : kind === "clump" ? "clump" : "terrain";
	const marker = location.terrain?.find(
		(row) => row.id === `${collection}:${index}`,
	);
	return marker ? terrainLabel(marker) : member.name;
}
