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
import type { RemovalTarget, TileArea } from "./location-removal.ts";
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

/** Allow removal only for objects whose state can be discarded safely. */
export function objectRemovalProblem(value: SavedObject): string | undefined {
	if (value.$type === "$unknown") return "Unknown object data.";
	if ((value.modData?.length ?? 0) > 0) return "Contains custom data.";
	if (value.$type === "StardewValley.Fence") {
		if (value.heldObject != null) return "Has an attachment.";
		if (
			value.isGate !== true &&
			fenceChoices.some(({ id }) => id === value.itemId)
		)
			return undefined;
	} else if (
		value.$type === "StardewValley.Object" &&
		value.bigCraftable === true &&
		machineChoices.some(({ id }) => id === value.itemId)
	) {
		// A remembered recipe input alone is history. Held output and a live
		// production timer represent an uncollected or unfinished batch.
		if (value.readyForHarvest === true || value.heldObject != null)
			return "Contains a machine batch.";
		if ((value.minutesUntilReady ?? 0) > 0) return "A batch is in progress.";
		return undefined;
	}
	return "This object type is protected.";
}

/** A replacement needs two distinct palette choices in the same family. */
export function canReplaceFarmObject(source: string, destination: string) {
	return (
		source !== destination &&
		[fenceChoices, machineChoices].some(
			(choices) =>
				choices.some(({ id }) => id === source) &&
				choices.some(({ id }) => id === destination),
		)
	);
}

export type PlaceFarmObjects = (
	| { readonly type: "farm-fences-place" }
	| { readonly type: "farm-objects-place" }
) & {
	readonly locationIndex: number;
	readonly itemId: string;
	readonly replaceItemId?: string;
	readonly tiles: readonly MapTile[];
};

export function planFarmObjectPlacement(
	map: Pick<LocationMap, "width" | "height" | "placement">,
	occupancy: FarmOccupancy,
	scope: TileArea | "farm",
	pattern: FlooringFillMode,
	replacement?: { itemId: string; targets: readonly RemovalTarget[] },
): {
	tiles: Array<MapTile & { previous?: string }>;
	blocked: number;
	problems?: readonly string[];
} {
	const tiles: Array<MapTile & { previous?: string }> = [];
	let blocked = 0;
	if (occupancy.incomplete) return { tiles, blocked };

	// Match only the exact source item. Other object types and empty slots
	// are outside Replace, while protected matching records get a reason.
	const matching = new Map<string, RemovalTarget>();
	for (const target of replacement?.targets ?? []) {
		if (target.group === "objects" && target.itemId === replacement?.itemId)
			matching.set(`${target.area.left},${target.area.top}`, target);
	}
	const problems = new Set<string>();
	for (const tile of placementPatternTiles(map, scope, pattern)) {
		const target = matching.get(`${tile.x},${tile.y}`);
		if (replacement && !target) continue;
		if (target?.blockedReason !== undefined) {
			problems.add(target.blockedReason);
			blocked++;
			continue;
		}
		// Ignore just the outgoing record. A path can share the tile, but
		// other occupancy still blocks the swap.
		if (
			farmMapAllowsPlacement(map, tile) &&
			farmOccupancyProblem(occupancy, tile, undefined, true, target?.index) ===
				undefined
		)
			tiles.push(
				replacement ? { ...tile, previous: replacement.itemId } : tile,
			);
		else blocked++;
	}
	return {
		tiles,
		blocked,
		...(problems.size > 0 ? { problems: [...problems] } : {}),
	};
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
		(action.replaceItemId !== undefined &&
			!canReplaceFarmObject(action.replaceItemId, choice.id)) ||
		action.tiles.length === 0
	)
		return Result.fail(new MutationError("No eligible object placement."));

	// Re-read the exact source and its protections before writing any tile.
	// Track original dictionary indexes so replacements preserve Storage keys.
	const sourceIndexes = new Map<string, number>();
	if (action.replaceItemId !== undefined) {
		for (const [index, { key, value }] of (farm.objects ?? []).entries()) {
			if (
				value.$type ===
					("health" in choice
						? "StardewValley.Fence"
						: "StardewValley.Object") &&
				value.itemId === action.replaceItemId
			)
				sourceIndexes.set(`${key.X},${key.Y}`, index);
		}
	}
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
		const index = sourceIndexes.get(key);
		if (action.replaceItemId !== undefined) {
			const source =
				index === undefined ? undefined : farm.objects?.[index]?.value;
			if (!source)
				return Result.fail(
					new MutationError("The replacement source changed."),
				);
			const protection = objectRemovalProblem(source);
			if (protection !== undefined)
				return Result.fail(new MutationError(protection));
		}
		const problem = farmOccupancyProblem(
			occupancy,
			tile,
			undefined,
			true,
			index,
		);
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
		const index = sourceIndexes.get(`${tile.x},${tile.y}`);
		if (index === undefined) objects.push(entry);
		else objects[index] = entry;
	}
	return Result.succeed({
		label:
			action.replaceItemId !== undefined
				? `Replace ${action.tiles.length} farm objects`
				: "health" in choice
					? `Place ${action.tiles.length} fence segments`
					: `Place ${action.tiles.length} farm objects`,
		review: "standalone" as const,
	});
}
