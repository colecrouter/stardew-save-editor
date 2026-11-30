import { Result } from "effect";

import { chestOwnerId, placedObjectPath } from "./chest-storage.ts";
import type { SaveDocument } from "./domain.ts";
import type { InventoryIdentityState } from "./inventory-transition.ts";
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
	isMovableChest,
	isSharedFarmChest,
	moveObjectGeometry,
	readFarmOccupancy,
	type SavedObject,
} from "./location-placement.ts";
import type { RemovalTarget, TileArea } from "./location-removal.ts";
import { MutationError } from "./mutation-error.ts";
import { record } from "./plain-data.ts";

// Vanilla fence health starts at twice the catalog value. Use the midpoint
// of Stardew's small random adjustment for deterministic save edits.
export const fenceChoices = [
	{ id: "322", name: "Wood Fence", health: 56 },
	{ id: "323", name: "Stone Fence", health: 120 },
	{ id: "324", name: "Iron Fence", health: 250 },
	{ id: "298", name: "Hardwood Fence", health: 560 },
	// Fresh gates double their current health after initializing max health.
	{ id: "325", name: "Gate", health: 200 },
] as const;

// These outdoor machines use plain Object records and have no placement-time
// production trigger. Use their idle sprite and start with an empty batch.
const machineChoices = [
	{ id: "12", name: "Keg", spriteIndex: 12, price: 50 },
	{ id: "13", name: "Furnace", spriteIndex: 13, price: 50 },
	{ id: "15", name: "Preserves Jar", spriteIndex: 15, price: 50 },
	{ id: "16", name: "Cheese Press", spriteIndex: 16, price: 50 },
	{ id: "17", name: "Loom", spriteIndex: 17, price: 50 },
	{ id: "19", name: "Oil Maker", spriteIndex: 19, price: 50 },
	{ id: "24", name: "Mayonnaise Machine", spriteIndex: 24, price: 50 },
] as const;

// Decorations use the default big-craftable path or the Sign constructor
// selected by Stardew’s sign_item tag.
const decorChoices = [
	{ id: "36", name: "Lawn Flamingo", spriteIndex: 36, price: 50 },
	{ id: "37", name: "Wood Sign", spriteIndex: 37, price: 5, sign: true },
	{ id: "38", name: "Stone Sign", spriteIndex: 38, price: 5, sign: true },
	{ id: "39", name: "Dark Sign", spriteIndex: 39, price: 5, sign: true },
	{ id: "47", name: "Grave Stone", spriteIndex: 47, price: 50 },
	{
		id: "83",
		name: "Wicked Statue",
		spriteIndex: 83,
		price: 0,
		outdoorOnly: true,
	},
	{
		id: "94",
		name: "Singing Stone",
		spriteIndex: 94,
		price: 0,
		outdoorOnly: true,
	},
] as const;
export const craftableChoices = [...machineChoices, ...decorChoices];

function hasUnsupportedOwnedState(value: unknown): boolean {
	if (Array.isArray(value)) return value.some(hasUnsupportedOwnedState);
	if (!record(value)) return false;
	// Owned data can contain its own custom records or storage dependencies.
	return (
		value["$type"] === "$unknown" ||
		(Array.isArray(value["modData"]) && value["modData"].length > 0) ||
		(value["$type"] === "StardewValley.Objects.Chest" &&
			((value["globalInventoryId"] != null &&
				value["globalInventoryId"] !== "") ||
				value["specialChestType"] === "JunimoChest")) ||
		Object.values(value).some(hasUnsupportedOwnedState)
	);
}

// Verify both class and ID before treating a record as a palette object.
function matchesPaletteObject(value: SavedObject) {
	if (value.$type === "StardewValley.Fence")
		return fenceChoices.some(({ id }) => id === value.itemId);
	return craftableChoices.some(
		(choice) =>
			value.$type ===
				("sign" in choice
					? "StardewValley.Objects.Sign"
					: "StardewValley.Object") &&
			value.bigCraftable === true &&
			value.itemId === choice.id,
	);
}

/** Protect records whose dependencies or custom state the editor cannot account for. */
export function objectRemovalProblem(value: SavedObject): string | undefined {
	if (value.$type === "$unknown") return "Unknown object data.";
	if ((value.modData?.length ?? 0) > 0) return "Contains custom data.";
	if (isSharedFarmChest(value))
		return value.heldObject == null ? undefined : "Contains unsupported state.";

	if (
		hasUnsupportedOwnedState(value.heldObject) ||
		hasUnsupportedOwnedState(value.lastInputItem) ||
		(value.$type === "StardewValley.Objects.Sign" &&
			hasUnsupportedOwnedState(value.displayItem)) ||
		(isMovableChest(value) && hasUnsupportedOwnedState(value.items))
	)
		return "Contains custom or linked contents.";

	// Other equipment may need a location cleanup hook before removal.
	if (isMovableChest(value) || matchesPaletteObject(value)) return undefined;
	return "This object type is protected.";
}

export type ObjectDiscard =
	| "chest slots"
	| "attachments"
	| "sign displays"
	| "sign messages"
	| "machine batches";

/** Count owned state that disappears with a supported object record. */
export function objectDiscard(
	value: SavedObject,
): Partial<Record<ObjectDiscard, number>> {
	if (value.$type === "$unknown") return {};
	const discarded: Partial<Record<ObjectDiscard, number>> = {};
	if (isMovableChest(value)) {
		const slots = value.items?.filter((item) => item != null).length ?? 0;
		if (slots > 0) discarded["chest slots"] = slots;
	}
	if (value.$type === "StardewValley.Objects.Sign" && value.displayItem != null)
		discarded["sign displays"] = 1;
	if (
		value.$type === "StardewValley.Objects.Sign" &&
		(value.signText ?? "") !== ""
	)
		discarded["sign messages"] = 1;
	const machine =
		value.$type === "StardewValley.Object" &&
		machineChoices.some(({ id }) => id === value.itemId);
	// A remembered recipe is history. Held state or a live timer is a batch.
	if (
		machine &&
		(value.heldObject != null ||
			value.readyForHarvest === true ||
			(value.minutesUntilReady ?? 0) > 0)
	)
		discarded["machine batches"] = 1;
	else if (value.heldObject != null) discarded.attachments = 1;
	return discarded;
}

/** A replacement needs two distinct palette choices in the same family. */
export function canReplaceFarmObject(source: string, destination: string) {
	return (
		source !== destination &&
		[fenceChoices, machineChoices, decorChoices].some(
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
	readonly discardConfirmed?: boolean;
	readonly tiles: readonly MapTile[];
};

export function planFarmObjectPlacement(
	map: Pick<LocationMap, "width" | "height" | "placement">,
	occupancy: FarmOccupancy,
	scope: TileArea,
	pattern: FlooringFillMode,
	replacement?: { itemId: string; targets: readonly RemovalTarget[] },
): {
	tiles: Array<
		MapTile & { previous?: string; discard?: RemovalTarget["discard"] }
	>;
	blocked: number;
	problems?: readonly string[];
} {
	const tiles: Array<
		MapTile & { previous?: string; discard?: RemovalTarget["discard"] }
	> = [];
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
				replacement
					? {
							...tile,
							previous: replacement.itemId,
							...(target?.discard && Object.keys(target.discard).length > 0
								? { discard: target.discard }
								: {}),
						}
					: tile,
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
	inventory?: InventoryIdentityState,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	// Keep the existing fence command and resolve each action against its own
	// allowlist. A caller cannot place an arbitrary inventory or saved record.
	const choice = (
		action.type === "farm-fences-place" ? fenceChoices : craftableChoices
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
				matchesPaletteObject(value) &&
				value.$type !== "$unknown" &&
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
			// The preview may name discardable state, but only an explicit
			// confirmation can authorize the queued replacement.
			if (
				action.discardConfirmed !== true &&
				Object.keys(objectDiscard(source)).length > 0
			)
				return Result.fail(
					new MutationError(
						"Confirm discarding the replaced objects’ contents.",
					),
				);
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
	const identities =
		inventory && sourceIndexes.size > 0
			? { ...inventory.identities }
			: undefined;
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
						isGate: choice.id === "325",
						gatePosition: 0,
						canBeSetDown: true,
						canBeGrabbed: true,
						health: choice.id === "325" ? choice.health * 2 : choice.health,
						maxHealth: choice.health,
					}
				: {
						$type:
							"sign" in choice
								? "StardewValley.Objects.Sign"
								: "StardewValley.Object",
						itemId: choice.id,
						name: choice.name,
						type: "Crafting",
						category: -9,
						stack: 1,
						price: choice.price,
						bigCraftable: true,
						setOutdoors: true,
						setIndoors: !("outdoorOnly" in choice),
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
		else {
			objects[index] = entry;
			// The new record reuses the slot, but any outgoing Storage owner
			// (including a held container) has been removed with its contents.
			if (identities) {
				const path = placedObjectPath(
					`locations.${action.locationIndex}`,
					index,
				);
				delete identities[chestOwnerId(path)];
				delete identities[chestOwnerId(`${path}.heldObject`)];
			}
		}
	}
	return Result.succeed({
		label:
			action.replaceItemId !== undefined
				? `Replace ${action.tiles.length} farm objects`
				: "health" in choice
					? `Place ${action.tiles.length} fence segments`
					: `Place ${action.tiles.length} farm objects`,
		review: "standalone" as const,
		inventory:
			inventory && identities ? { ...inventory, identities } : inventory,
	});
}
