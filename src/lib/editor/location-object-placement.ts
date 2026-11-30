import { Result } from "effect";

import type { SaveDocument } from "./domain.ts";
import {
	type FlooringFillMode,
	placementPatternTiles,
} from "./location-flooring.ts";
import type { MapTile } from "./location-interaction.ts";
import type { LocationMap } from "./location-map.ts";
import {
	farmMapAllowsPlacement,
	type FarmOccupancy,
	farmOccupancyProblem,
	moveObjectGeometry,
	readFarmOccupancy,
	type SavedObject,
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

// These outdoor machines use plain Object records and have no placement-time
// production trigger. Use their idle sprite and start with an empty batch.
export const machineChoices = [
	{ id: "12", name: "Keg", spriteIndex: 12, price: 50 },
	{ id: "13", name: "Furnace", spriteIndex: 13, price: 50 },
	{ id: "15", name: "Preserves Jar", spriteIndex: 15, price: 50 },
] as const;

export type PlaceFarmObjects = (
	| { readonly type: "farm-fences-place" }
	| { readonly type: "farm-objects-place" }
) & {
	readonly locationIndex: number;
	readonly itemId: string;
	readonly tiles: readonly MapTile[];
};

export function planFarmObjectPlacement(
	map: Pick<LocationMap, "width" | "height" | "placement">,
	occupancy: FarmOccupancy,
	scope: TileArea | "farm",
	pattern: FlooringFillMode,
) {
	const tiles: MapTile[] = [];
	let blocked = 0;
	if (occupancy.incomplete) return { tiles, blocked };

	// A path can share the tile. Only the rest of the saved occupancy and
	// the static map determine whether its object slot can take a new object.
	for (const tile of placementPatternTiles(map, scope, pattern)) {
		if (
			farmMapAllowsPlacement(map, tile) &&
			farmOccupancyProblem(occupancy, tile, undefined, true) === undefined
		)
			tiles.push(tile);
		else blocked++;
	}
	return { tiles, blocked };
}

export function applyFarmObjectPlacement(
	document: SaveDocument,
	action: PlaceFarmObjects,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	// Keep the existing fence command and resolve each action against its own
	// allowlist. A caller cannot place an arbitrary inventory or saved record.
	const choice = (
		action.type === "farm-fences-place" ? fenceChoices : machineChoices
	).find(({ id }) => id === action.itemId);
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		!choice ||
		action.tiles.length === 0
	)
		return Result.fail(new MutationError("No eligible object placement."));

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
				new MutationError("The object preview contains an invalid tile."),
			);
		const problem = farmOccupancyProblem(occupancy, tile, undefined, true);
		if (problem !== undefined) return Result.fail(new MutationError(problem));
		seen.add(key);
	}

	// Construct fresh state per tile. Geometry uses the same writer as Move
	// and Copy so all three agree on the tile anchor and saved pixel box.
	const objects = (farm.objects ??= []);
	for (const tile of action.tiles) {
		const value: SavedObject =
			"health" in choice
				? {
						$type: "StardewValley.Fence",
						itemId: choice.id,
						name: choice.name,
						type: "Crafting",
						stack: 1,
						price: 1,
						isGate: false,
						canBeSetDown: true,
						canBeGrabbed: true,
						health: choice.health,
						maxHealth: choice.health,
					}
				: {
						$type: "StardewValley.Object",
						itemId: choice.id,
						name: choice.name,
						type: "Crafting",
						category: -9,
						stack: 1,
						price: choice.price,
						bigCraftable: true,
						canBeSetDown: true,
						canBeGrabbed: true,
						parentSheetIndex: choice.spriteIndex,
						indexInTileSheet: choice.spriteIndex,
						minutesUntilReady: 0,
						readyForHarvest: false,
					};
		const entry = { key: { X: tile.x, Y: tile.y }, value };
		moveObjectGeometry(entry, tile);
		objects.push(entry);
	}
	return Result.succeed({
		label:
			"health" in choice
				? `Place ${action.tiles.length} fence segments`
				: `Place ${action.tiles.length} farm objects`,
		review: "standalone" as const,
	});
}
