import { seasonName } from "../../calendar/i18n/calendar.svelte.ts";
import type { RemovalGroup } from "../removal.ts";
import type { soilActions } from "../soil.ts";

// Only palette entries use this index. Saved records require an exact
// description key and any explicit display override.
export function materialName(
	materials: ReadonlyMap<string, string>,
	qualifiedId: string,
	fallback: string,
) {
	return materials.get(qualifiedId) ?? fallback;
}
export function seedSeason(value: string) {
	const key = value.toLowerCase();
	return key === "spring" ||
		key === "summer" ||
		key === "fall" ||
		key === "winter"
		? seasonName(key)
		: value;
}
const actions = $derived({
	till: "Till",
	plant: "Plant",
	water: "Water",
	"remove-crops": "Remove crops",
	untill: "Untill",
	"plant-grass": "Plant grass starter",
	"plant-tree-seed": "Plant tree seed",
	"place-tree": "Place mature tree",
	"plant-fruit-sapling": "Plant fruit sapling",
	"place-fruit-tree": "Place mature fruit tree",
	"place-clump": "Place large obstacle",
});
export function soilLabel(id: (typeof soilActions)[number]["id"]) {
	return actions[id];
}
const groups = $derived({
	debris: "Debris and large obstacles",
	grass: "Grass",
	trees: "Untapped wild trees",
	"fruit-trees": "Fruit trees",
	bushes: "Saved bushes",
	"giant-crops": "Giant crops",
	flooring: "Flooring",
	objects: "Objects",
});
export function removalLabel(id: RemovalGroup) {
	return groups[id];
}
// Species are tree choices, even where a fruit item shares the name.
export function vegetationName(
	materials: ReadonlyMap<string, string>,
	name: string,
) {
	switch (name) {
		case /* @wc-ignore */ "Oak":
			return "Oak";
		case /* @wc-ignore */ "Maple":
			return "Maple";
		case /* @wc-ignore */ "Pine":
			return "Pine";
		case /* @wc-ignore */ "Mahogany":
			return "Mahogany";
		case /* @wc-ignore */ "Mushroom":
			return "Mushroom";
		case /* @wc-ignore */ "Mystic":
			return "Mystic";
		case /* @wc-ignore */ "Cherry":
			return "Cherry";
		case /* @wc-ignore */ "Apricot":
			return "Apricot";
		case /* @wc-ignore */ "Orange":
			return "Orange";
		case /* @wc-ignore */ "Peach":
			return "Peach";
		case /* @wc-ignore */ "Pomegranate":
			return "Pomegranate";
		case /* @wc-ignore */ "Apple":
			return "Apple";
		case /* @wc-ignore */ "Banana":
			return "Banana";
		case /* @wc-ignore */ "Mango":
			return "Mango";
		// The grass terrain IDs (1 and 7) are different from the starter items.
		case /* @wc-ignore */ "Grass Starter":
			return materialName(materials, /* @wc-ignore */ "(O)297", name);
		case /* @wc-ignore */ "Blue Grass Starter":
			return materialName(
				materials,
				/* @wc-ignore */ "(O)BlueGrassStarter",
				name,
			);
		default:
			return name;
	}
}
// Flooring IDs are terrain materials, distinct from inventory IDs.
const floors = $derived<Record<string, string>>({
	"0": "Wood Floor",
	"1": "Stone Floor",
	"2": "Weathered Floor",
	"3": "Crystal Floor",
	"4": "Straw Floor",
	"5": "Gravel Path",
	"6": "Wood Path",
	"7": "Crystal Path",
	"8": "Cobblestone Path",
	"9": "Stepping Stone Path",
	"10": "Brick Floor",
	"11": "Rustic Plank Floor",
	"12": "Stone Walkway Floor",
});
export function floorLabel(id: string, fallback: string) {
	return Object.hasOwn(floors, id) ? (floors[id] ?? fallback) : fallback;
}
