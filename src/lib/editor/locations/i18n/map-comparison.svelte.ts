import { buildingLabel } from "../../farm/i18n/building-labels.svelte.ts";
import type { Names } from "../../inventory/i18n/history.svelte.ts";
import { displayItemName } from "../../inventory/item-names.svelte.ts";
import type { MapComparison } from "../map-comparison.ts";
import { terrainLabel } from "./inspection.svelte.ts";

const captions = $derived({
	title: "Farm map",
	terrain: "Terrain",
	object: "Placed object",
	building: "Building footprint",
	furniture: "Placed furniture",
	clump: "Large obstacle or crop",
	bush: "Bush",
});
export function mapTitle() {
	return captions.title;
}

function occupant(
	value: MapComparison["before"],
	names: Names,
	buildingName: (key: string) => string,
) {
	if (!value) return "—";
	if (value.kind === "building") return buildingLabel(value, buildingName);
	if (value.kind === "item") return displayItemName(value, names);
	const name = terrainLabel(value.marker);
	if (value.moisture === undefined) return name;
	if (value.moisture === 1) return `${name} · Watered`;
	if (value.moisture === 0) return `${name} · Dry`;
	return `${name} · Moisture state ${value.moisture}`;
}

export function mapRow(
	map: MapComparison,
	names: Names,
	buildingName: (key: string) => string,
) {
	// Keep large area edits compact without inventing a rectangular selection.
	const first = map.tiles[0];
	const count = map.tiles.length;
	const sample = map.tiles
		.slice(0, 3)
		.map(({ x, y }) => `(${x}, ${y})`)
		.join(", ");
	const context =
		first && count === 1
			? `Tile ${first.x}, ${first.y}`
			: count > 3
				? `${count} tiles including ${sample}`
				: `${count} tiles: ${sample}`;
	return {
		label: captions[map.layer],
		context,
		before: occupant(map.before, names, buildingName),
		after: occupant(map.after, names, buildingName),
	};
}
