import type { MapTile } from "./interaction.ts";
import type { FarmOccupancy } from "./placement.ts";

/** Index mature wild trunks in the saved arrangement. */
export function matureTreeTiles(occupancy: FarmOccupancy) {
	return new Set(
		occupancy.blocked.flatMap(({ x, y, terrainKind }) =>
			terrainKind === "mature-wild-tree" ? [`${x},${y}`] : [],
		),
	);
}

/** A newly established mature wild tree needs one clear tile between trunks. */
export function matureWildTreeSpacingProblem(
	trees: ReadonlySet<string>,
	tile: MapTile,
) {
	for (let y = tile.y - 1; y <= tile.y + 1; y++)
		for (let x = tile.x - 1; x <= tile.x + 1; x++)
			if (trees.has(`${x},${y}`)) return "Too close to a mature wild tree";
	return undefined;
}
