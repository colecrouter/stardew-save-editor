import type { MapTile } from "./interaction.ts";
import type { FarmOccupancy } from "./placement.ts";

/** Bare soil and walkable approaches reserve tiles without blocking growth. */
export function fruitGrowthOccupancy(occupancy: FarmOccupancy): FarmOccupancy {
	return {
		...occupancy,
		blocked: occupancy.blocked.filter(
			({ terrainKind, doorApproach }) =>
				terrainKind !== "bare-soil" && doorApproach !== true,
		),
	};
}

/** All saved tree trunks, including seeds, compete with a fruit tree for space. */
export function fruitTreeNeighbors(occupancy: FarmOccupancy) {
	return new Set(
		occupancy.blocked.flatMap(({ x, y, terrainKind }) =>
			terrainKind === "fruit-tree" ||
			terrainKind === "wild-tree" ||
			terrainKind === "mature-wild-tree"
				? [`${x},${y}`]
				: [],
		),
	);
}

/** Placement and transfer check the same rings against their own final claims. */
export function fruitTreeSpacingProblem(
	{ x, y }: MapTile,
	hasTree: (key: string) => boolean,
	blocksGrowth?: (tile: MapTile, key: string) => boolean,
) {
	for (let dy = -2; dy <= 2; dy++)
		for (let dx = -2; dx <= 2; dx++) {
			if (dx === 0 && dy === 0) continue;
			const neighbor = { x: x + dx, y: y + dy };
			const key = `${neighbor.x},${neighbor.y}`;
			if (hasTree(key)) return "tree";
			if (
				Math.abs(dx) <= 1 &&
				Math.abs(dy) <= 1 &&
				blocksGrowth?.(neighbor, key) === true
			)
				return "growth";
		}
	return undefined;
}

/** Protect existing saplings from new blockers, including diagonal neighbors. */
export function fruitSaplingClearance(occupancy: FarmOccupancy) {
	const trunks = new Set(
		occupancy.blocked.flatMap(({ x, y, youngFruit }) =>
			youngFruit === true ? [`${x},${y}`] : [],
		),
	);
	return (tile: MapTile, radius = 1) => {
		if (trunks.size === 0) return undefined;
		// Solid records affect the immediate ring. Tree trunks also compete
		// for growth space out to two tiles.
		for (let y = tile.y - radius; y <= tile.y + radius; y++)
			for (let x = tile.x - radius; x <= tile.x + radius; x++)
				if (trunks.has(`${x},${y}`))
					return `Fruit tree at (${x}, ${y}) needs clear ground around it to grow.`;
		return undefined;
	};
}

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
