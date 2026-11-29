import { Result } from "effect";

import type { SaveDocument } from "./domain.ts";
import {
	type FlooringFillMode,
	placementPatternTiles,
} from "./location-flooring.ts";
import type { MapTile } from "./location-interaction.ts";
import type { LocationMap } from "./location-map.ts";
import {
	type FarmOccupancy,
	farmOccupancyProblem,
	readFarmOccupancy,
} from "./location-placement.ts";
import type { TileArea } from "./location-removal.ts";
import { MutationError } from "./mutation-error.ts";

// Vanilla fence health starts at twice the catalog value. Use the midpoint
// of Stardew's small random adjustment for deterministic save edits.
export const fenceChoices = [
	{ id: "322", name: "Wood Fence", health: 56 },
	{ id: "323", name: "Stone Fence", health: 120 },
	{ id: "324", name: "Iron Fence", health: 250 },
	{ id: "298", name: "Hardwood Fence", health: 560 },
] as const;

export interface PlaceFarmFences {
	readonly type: "farm-fences-place";
	readonly locationIndex: number;
	readonly itemId: string;
	readonly tiles: readonly MapTile[];
}

export function planFencePlacement(
	map: Pick<LocationMap, "width" | "height" | "placement">,
	occupancy: FarmOccupancy,
	scope: TileArea | "farm",
	pattern: FlooringFillMode,
) {
	const tiles: MapTile[] = [];
	let blocked = 0;
	if (occupancy.incomplete) return { tiles, blocked };

	// A path can share the tile. Only the rest of the saved occupancy and
	// the static map determine whether its object slot can take a fence.
	for (const tile of placementPatternTiles(map, scope, pattern)) {
		if (
			map.placement.has(tile.y * map.width + tile.x) &&
			farmOccupancyProblem(occupancy, tile, undefined, true) === undefined
		)
			tiles.push(tile);
		else blocked++;
	}
	return { tiles, blocked };
}

export function applyFarmFencePlacement(
	document: SaveDocument,
	action: PlaceFarmFences,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	const fence = fenceChoices.find(({ id }) => id === action.itemId);
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		!fence ||
		action.tiles.length === 0
	)
		return Result.fail(new MutationError("No eligible fence placement."));

	// Validate the whole preview again before appending any objects. Existing
	// dictionary indexes stay stable, including identities used by Storage.
	const occupancy = readFarmOccupancy(farm);
	const seen = new Set<string>();
	for (const tile of action.tiles) {
		const key = `${tile.x},${tile.y}`;
		if (
			![tile.x, tile.y].every(
				(value) => Number.isInteger(value) && value >= 0 && value < 110,
			) ||
			seen.has(key)
		)
			return Result.fail(
				new MutationError("The fence preview contains an invalid tile."),
			);
		const problem = farmOccupancyProblem(occupancy, tile, undefined, true);
		if (problem !== undefined) return Result.fail(new MutationError(problem));
		seen.add(key);
	}

	const objects = (farm.objects ??= []);
	for (const { x, y } of action.tiles) {
		const key = { X: x, Y: y };
		const pixel = { X: x * 64, Y: y * 64 };
		objects.push({
			key,
			value: {
				$type: "StardewValley.Fence",
				itemId: fence.id,
				name: fence.name,
				type: "Crafting",
				stack: 1,
				price: 1,
				isGate: false,
				canBeSetDown: true,
				canBeGrabbed: true,
				health: fence.health,
				maxHealth: fence.health,
				tileLocation: { ...key },
				boundingBox: {
					...pixel,
					Width: 64,
					Height: 64,
					Location: { ...pixel },
					Size: { X: 64, Y: 64 },
				},
			},
		});
	}
	return Result.succeed({
		label: `Place ${action.tiles.length} fence segments`,
		review: "standalone" as const,
	});
}
