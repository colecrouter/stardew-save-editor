import type { Resources } from "../../resources.svelte.ts";
import type { MapReview } from "../map-review.ts";
import { materialName } from "./materials.svelte.ts";

const labels = $derived({ mixed: "Remove farm obstacles and flooring" });

// Resolve names at display time so the same receipt works in history and
// in Undo and Redo notices after a language switch.
export function mapHistory(
	materials: ReadonlyMap<string, string>,
	{ edit }: MapReview,
	{ buildingName }: Awaited<Resources["buildingLabels"]>,
) {
	if ("name" in edit) {
		const name =
			edit.action === "building"
				? buildingName(edit.name)
				: materialName(materials, `(F)${edit.id}`, edit.name);
		return `Place ${name}`;
	}
	// Each action owns its full phrase, including the noun the count modifies.
	const { action, count } = edit;
	switch (action) {
		case "remove-mixed":
			return labels.mixed;
		case "move":
			return count === 1
				? `Move ${count} farm record`
				: `Move ${count} farm records`;
		case "copy":
			return count === 1
				? `Copy ${count} farm record`
				: `Copy ${count} farm records`;
		case "flooring":
			return count === 1
				? `Place flooring on ${count} tile`
				: `Place flooring on ${count} tiles`;
		case "replace":
			return count === 1
				? `Replace ${count} farm object`
				: `Replace ${count} farm objects`;
		case "fences":
			return count === 1
				? `Place ${count} fence segment`
				: `Place ${count} fence segments`;
		case "objects":
			return count === 1
				? `Place ${count} farm object`
				: `Place ${count} farm objects`;
		case "remove-objects":
			return count === 1
				? `Remove ${count} farm object`
				: `Remove ${count} farm objects`;
		case "remove-flooring":
			return count === 1
				? `Remove ${count} flooring tile`
				: `Remove ${count} flooring tiles`;
		case "remove-obstacles":
			return count === 1
				? `Remove ${count} farm obstacle`
				: `Remove ${count} farm obstacles`;
		case "place-clump":
			return count === 1
				? `Place ${count} large obstacle`
				: `Place ${count} large obstacles`;
		case "till":
			return count === 1 ? `Till ${count} tile` : `Till ${count} tiles`;
		case "plant":
			return count === 1 ? `Plant on ${count} tile` : `Plant on ${count} tiles`;
		case "water":
			return count === 1 ? `Water ${count} tile` : `Water ${count} tiles`;
		case "remove-crops":
			return count === 1 ? `Remove ${count} crop` : `Remove ${count} crops`;
		case "untill":
			return count === 1 ? `Untill ${count} tile` : `Untill ${count} tiles`;
		case "plant-grass":
			return count === 1
				? `Plant grass on ${count} tile`
				: `Plant grass on ${count} tiles`;
		case "plant-tree-seed":
			return count === 1
				? `Plant ${count} tree seed`
				: `Plant ${count} tree seeds`;
		case "place-tree":
			return count === 1
				? `Place ${count} mature tree`
				: `Place ${count} mature trees`;
		case "plant-fruit-sapling":
			return count === 1
				? `Plant ${count} fruit sapling`
				: `Plant ${count} fruit saplings`;
		case "place-fruit-tree":
			return count === 1
				? `Place ${count} mature fruit tree`
				: `Place ${count} mature fruit trees`;
	}
}
