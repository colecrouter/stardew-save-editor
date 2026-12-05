import { Result } from "effect";

import {
	chestOwnerId,
	placedObjectPath,
	sprinklerEnricher,
} from "../chest-storage.ts";
import type { SaveDocument } from "../domain.ts";
import type { InventoryIdentityState } from "../inventory-transition.ts";
import { MutationError } from "../mutation-error.ts";
import { record } from "../plain-data.ts";
import { hasSeparateWalletItems } from "../storage-policy.ts";
import { type FlooringFillMode, placementPatternTiles } from "./flooring.ts";
import type { MapTile } from "./interaction.ts";
import { farmMapContains, rulesForSavedFarm } from "./map-rules.ts";
import type { LocationMap } from "./map.ts";
import {
	farmMapAllowsPlacement,
	farmMapAllowsSprinkler,
	type FarmOccupancy,
	farmOccupancyProblem,
	indexFarmOccupancy,
	isMovableChest,
	isSharedFarmChest,
	moveObjectGeometry,
	readFarmOccupancy,
	type SavedObject,
	sharedChestEndpointProblem,
} from "./placement.ts";
import type { RemovalTarget, TileArea } from "./removal.ts";
import { fruitSaplingClearance } from "./tree-spacing.ts";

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
	{ id: "20", name: "Recycling Machine", spriteIndex: 20, price: 50 },
	{ id: "21", name: "Crystalarium", spriteIndex: 21, price: 50 },
	{ id: "25", name: "Seed Maker", spriteIndex: 25, price: 50 },
	{ id: "90", name: "Bone Mill", spriteIndex: 90, price: 0 },
	{ id: "114", name: "Charcoal Kiln", spriteIndex: 114, price: 0 },
	{
		id: "158",
		name: "Slime Egg-Press",
		spriteIndex: 158,
		price: 0,
		outdoorOnly: true,
	},
	{ id: "182", name: "Geode Crusher", spriteIndex: 182, price: 0 },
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
// The four local chest variants share the craftable atlas and use vanilla
// capacities. Each palette entry also supplies the closed sprite for its lid.
const chestChoices = [
	{ id: "130", name: "Chest", spriteIndex: 130, price: 0, capacity: 36 },
	{ id: "232", name: "Stone Chest", spriteIndex: 232, price: 0, capacity: 36 },
	{
		id: "BigChest",
		name: "Big Chest",
		spriteIndex: 304,
		price: 0,
		capacity: 70,
	},
	{
		id: "BigStoneChest",
		name: "Big Stone Chest",
		spriteIndex: 328,
		price: 0,
		capacity: 70,
	},
] as const;
export const craftableChoices = [
	...machineChoices,
	...decorChoices,
	...chestChoices,
];

// Sprinklers are ordinary object records. Their watering radius is derived
// by the game from the ID and any installed attachment.
export const sprinklerChoices = [
	{
		id: "599",
		name: "Sprinkler",
		spriteIndex: 599,
		price: 100,
		sprinkler: true,
	},
	{
		id: "621",
		name: "Quality Sprinkler",
		spriteIndex: 621,
		price: 450,
		sprinkler: true,
	},
	{
		id: "645",
		name: "Iridium Sprinkler",
		spriteIndex: 645,
		price: 1000,
		sprinkler: true,
	},
] as const;
// The Workbench uses its own saved class for the crafting interaction.
const workbench = {
	id: "208",
	name: "Workbench",
	spriteIndex: 208,
	price: 1000,
	workbench: true,
} as const;
// Both fixtures need their saved subclasses for in-game interaction.
const torch = {
	id: "93",
	name: "Torch",
	spriteIndex: 93,
	price: 5,
	torch: true,
} as const;
const gardenPot = {
	id: "62",
	name: "Garden Pot",
	spriteIndex: 62,
	price: 1000,
	gardenPot: true,
	outdoorOnly: true,
} as const;

// Crab Pots use the ordinary object atlas but have their own water placement rule.
const crabPot = {
	id: "710",
	name: "Crab Pot",
	spriteIndex: 710,
	price: 50,
	crabPot: true,
} as const;

export function isSmallFarmObject(choice: (typeof farmObjectChoices)[number]) {
	return "sprinkler" in choice || "torch" in choice || "crabPot" in choice;
}

export const farmObjectChoices = [
	...craftableChoices,
	...sprinklerChoices,
	workbench,
	torch,
	gardenPot,
	crabPot,
];

function isFarmSprinkler(value: SavedObject) {
	return (
		(value.$type === "StardewValley.Object" ||
			value.$type === "StardewValley.Objects.ColoredObject") &&
		value.bigCraftable !== true &&
		sprinklerChoices.some(({ id }) => id === value.itemId)
	);
}

/** Check occupied slots so empty gaps never prevent replacing a chest. */
function chestReplacementProblem(
	capacity: number,
	discard: RemovalTarget["discard"],
) {
	if (discard?.attachments !== undefined)
		return "This chest has an attachment.";
	const occupied = discard?.["chest slots"] ?? 0;
	return occupied > capacity
		? `The replacement chest holds ${capacity} slots, but this chest uses ${occupied}.`
		: undefined;
}

export function hasUnsupportedOwnedState(value: unknown): boolean {
	if (Array.isArray(value)) return value.some(hasUnsupportedOwnedState);
	if (!record(value)) return false;
	// Owned data can contain its own custom records or storage dependencies.
	return (
		value["$type"] === "$unknown" ||
		(Array.isArray(value["modData"]) && value["modData"].length > 0) ||
		(value["$type"] === "StardewValley.Objects.Chest" &&
			(hasSeparateWalletItems({
				separateWalletItems: value["separateWalletItems"],
			}) ||
				(value["globalInventoryId"] != null &&
					value["globalInventoryId"] !== "") ||
				(value["specialChestType"] != null &&
					value["specialChestType"] !== "" &&
					value["specialChestType"] !== "None" &&
					value["specialChestType"] !== "BigChest"))) ||
		Object.values(value).some(hasUnsupportedOwnedState)
	);
}

// Verify both class and ID before treating a record as a palette object.
function matchesPaletteObject(value: SavedObject) {
	if (value.$type === "StardewValley.Objects.Chest")
		return isMovableChest(value);
	if (value.$type === "StardewValley.Objects.Workbench")
		return value.itemId === workbench.id && value.bigCraftable === true;
	if (value.$type === "StardewValley.Torch")
		return value.itemId === torch.id && value.bigCraftable !== true;
	if (value.$type === "StardewValley.Objects.IndoorPot")
		return (
			value.itemId === gardenPot.id &&
			value.bigCraftable === true &&
			value.hoeDirt?.crop == null &&
			value.bush == null &&
			value.heldObject == null &&
			(value.hoeDirt?.modData?.length ?? 0) === 0 &&
			["", "0"].includes(value.hoeDirt?.fertilizer ?? "")
		);

	if (value.$type === "StardewValley.Objects.CrabPot")
		return (
			value.itemId === crabPot.id &&
			value.bigCraftable !== true &&
			value.bait == null &&
			value.heldObject == null
		);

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
	if (isSharedFarmChest(value)) return sharedChestEndpointProblem(value);
	// These inventories are outside the ordinary slots the farm tools can
	// transfer or enumerate in a discard confirmation.
	if (
		value.$type === "StardewValley.Objects.Chest" &&
		hasSeparateWalletItems(value)
	)
		return "Contains separate-wallet items.";
	if (isFarmSprinkler(value) && value.heldObject != null) {
		// Only vanilla upgrade shapes can be assessed for loss or transferred.
		const attachment = value.heldObject;
		const enricher = sprinklerEnricher(value);
		const nozzle =
			attachment.$type === "StardewValley.Object" &&
			attachment.itemId === "915" &&
			attachment.bigCraftable !== true &&
			attachment.heldObject == null;
		if (nozzle && !hasUnsupportedOwnedState(attachment)) return undefined;
		if (
			enricher &&
			attachment.$type !== "$unknown" &&
			(attachment.modData?.length ?? 0) === 0 &&
			(enricher.modData?.length ?? 0) === 0 &&
			!hasSeparateWalletItems(enricher) &&
			!hasUnsupportedOwnedState(enricher.items)
		)
			return undefined;
		return "Contains an unsupported sprinkler attachment.";
	}
	if (
		hasUnsupportedOwnedState(value.heldObject) ||
		hasUnsupportedOwnedState(value.lastInputItem) ||
		(value.$type === "StardewValley.Objects.Sign" &&
			hasUnsupportedOwnedState(value.displayItem)) ||
		(isMovableChest(value) && hasUnsupportedOwnedState(value.items))
	)
		return "Contains custom or linked contents.";

	// Other equipment may need a location cleanup hook before removal.
	if (
		isFarmSprinkler(value) ||
		isMovableChest(value) ||
		matchesPaletteObject(value)
	)
		return undefined;
	return "This object type is protected.";
}

export type ObjectDiscard =
	| "chest slots"
	| "attachments"
	| "Enrichers"
	| "Pressure Nozzles"
	| "units of fertilizer"
	| "pieces of fruit"
	| "sign displays"
	| "sign messages"
	| "machine batches"
	| "furniture displays"
	| "stored furniture items";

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
	else if (value.heldObject != null) {
		const enricher = sprinklerEnricher(value);
		if (enricher) {
			discarded.Enrichers = 1;
			const fertilizer =
				enricher.items?.reduce(
					(count, item) =>
						count + (item && item.$type !== "$unknown" ? (item.stack ?? 1) : 0),
					0,
				) ?? 0;
			if (fertilizer > 0) discarded["units of fertilizer"] = fertilizer;
		} else if (isFarmSprinkler(value)) discarded["Pressure Nozzles"] = 1;
		else discarded.attachments = 1;
	}
	return discarded;
}

/** A replacement needs two distinct palette choices in the same family. */
export function canReplaceFarmObject(source: string, destination: string) {
	return (
		source !== destination &&
		[
			fenceChoices,
			machineChoices,
			decorChoices,
			chestChoices,
			sprinklerChoices,
		].some(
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

function canPlaceCrabPot(
	map: Pick<LocationMap, "width" | "height"> &
		Partial<Pick<LocationMap, "water" | "noCrabPots">>,
	{ x, y }: MapTile,
) {
	// The game requires water on both sides along at least one axis.
	// Bounds checks prevent row-edge neighbors from wrapping in the mask.
	const water = (tx: number, ty: number) =>
		tx >= 0 &&
		tx < map.width &&
		ty >= 0 &&
		ty < map.height &&
		map.water?.has(ty * map.width + tx) === true;
	return (
		water(x, y) &&
		map.noCrabPots?.has(y * map.width + x) === false &&
		((water(x - 1, y) && water(x + 1, y)) ||
			(water(x, y - 1) && water(x, y + 1)))
	);
}

type ObjectPlacementMap = Parameters<typeof planFarmObjectPlacement>[0];

/** Use identical static terrain restrictions in preview and Apply. */
function objectMapProblem(
	map: ObjectPlacementMap,
	tile: MapTile,
	sprinkler: boolean,
	waterPlacement: boolean,
) {
	if (!farmMapContains(map, tile)) return "The object must fit on the farm.";
	if (sprinkler && !farmMapAllowsSprinkler(map, tile))
		return "The map blocks sprinklers on some tiles.";
	if (waterPlacement)
		return canPlaceCrabPot(map, tile)
			? undefined
			: "Crab Pots need water with water on both sides along one axis.";
	return farmMapAllowsPlacement(map, tile)
		? undefined
		: "The map blocks placement on some tiles.";
}

/** Use the same saved-footprint and growth checks for Preview and Apply. */
function objectOccupancyCheck(
	occupancy: FarmOccupancy,
	map: ObjectPlacementMap,
) {
	const occupancyAt = indexFarmOccupancy(occupancy, map);
	const saplingProblem = fruitSaplingClearance(occupancy);
	return (tile: MapTile, allowFlooring: boolean, outgoing?: number) => {
		const occupied = farmOccupancyProblem(
			occupancyAt(tile),
			tile,
			allowFlooring,
			outgoing,
		);
		if (occupied !== undefined) return { reason: occupied, occupied: true };
		// A replacement retains the same occupied tile, so it introduces
		// no new obstruction to a sapling's growth.
		if (outgoing !== undefined) return undefined;
		const reason = saplingProblem(tile);
		return reason === undefined ? undefined : { reason, occupied: false };
	};
}

export function planFarmObjectPlacement(
	map: Pick<LocationMap, "width" | "height" | "placement"> &
		Partial<Pick<LocationMap, "noSprinklers" | "water" | "noCrabPots">>,
	occupancy: FarmOccupancy,
	scope: TileArea,
	pattern: FlooringFillMode,
	replacement?: {
		itemId: string;
		destinationId?: string;
		targets: readonly RemovalTarget[];
	},
	destinationId?: string,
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
	if (occupancy.incomplete)
		return {
			tiles,
			blocked,
			problems: ["Some saved objects have unknown footprints."],
		};

	// Match only the exact source item. Other object types and empty slots
	// are outside Replace, while protected matching records get a reason.
	const matching = new Map<string, RemovalTarget>();
	for (const target of replacement?.targets ?? []) {
		if (
			target.collection === "objects" &&
			target.group === "objects" &&
			target.itemId === replacement?.itemId
		)
			matching.set(`${target.area.left},${target.area.top}`, target);
	}
	const problems = new Set<string>();
	const chest = chestChoices.find(
		({ id }) => id === replacement?.destinationId,
	);
	const sprinkler = sprinklerChoices.some(
		({ id }) => id === (destinationId ?? replacement?.destinationId),
	);

	const waterPlacement = destinationId === crabPot.id;

	// Index the saved footprints once for the full selection. The outgoing
	// record is exempted by index on its own replacement tile.
	const checkOccupancy = objectOccupancyCheck(occupancy, map);
	for (const tile of placementPatternTiles(map, scope, pattern)) {
		const target = matching.get(`${tile.x},${tile.y}`);
		if (replacement && !target) continue;
		const problem =
			target?.blockedReason ??
			(chest
				? target?.sharedKey !== undefined
					? "Shared chests cannot be replaced with local storage."
					: chestReplacementProblem(chest.capacity, target?.discard)
				: undefined);
		if (problem !== undefined) {
			problems.add(problem);
			blocked++;
			continue;
		}
		// Ignore just the outgoing record. A path can share the tile, but
		// other occupancy still blocks the swap.
		const mapProblem = objectMapProblem(map, tile, sprinkler, waterPlacement);
		const collision =
			mapProblem === undefined
				? checkOccupancy(tile, !waterPlacement, target?.index)
				: undefined;
		const placementProblem =
			mapProblem ??
			(collision?.occupied === true
				? "Some tiles are already occupied."
				: collision?.reason);
		if (placementProblem !== undefined) {
			problems.add(placementProblem);
			blocked++;
		} else
			tiles.push(
				replacement
					? {
							...tile,
							previous: replacement.itemId,
							...(!sprinkler &&
							!chest &&
							target?.discard &&
							Object.keys(target.discard).length > 0
								? { discard: target.discard }
								: {}),
						}
					: tile,
			);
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
	map = rulesForSavedFarm(document, action.locationIndex),
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	// Keep the existing fence command and resolve each action against its own
	// allowlist. A caller cannot place an arbitrary inventory or saved record.
	const choice = (
		action.type === "farm-fences-place" ? fenceChoices : farmObjectChoices
	).find(({ id }) => id === action.itemId);
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		!choice ||
		!map ||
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
				(matchesPaletteObject(value) || isFarmSprinkler(value)) &&
				value.$type !== "$unknown" &&
				value.itemId === action.replaceItemId
			)
				sourceIndexes.set(`${key.X},${key.Y}`, index);
		}
	}
	// Apply validates the same claims against the current saved footprints.
	const checkOccupancy = objectOccupancyCheck(readFarmOccupancy(farm), map);
	const seen = new Set<string>();
	for (const tile of action.tiles) {
		const key = `${tile.x},${tile.y}`;
		if (seen.has(key))
			return Result.fail(
				new MutationError("The object preview contains an invalid tile."),
			);
		const mapProblem = objectMapProblem(
			map,
			tile,
			"sprinkler" in choice,
			"crabPot" in choice,
		);
		if (mapProblem !== undefined)
			return Result.fail(new MutationError(mapProblem));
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
			const discard = objectDiscard(source);
			if ("capacity" in choice) {
				const problem = chestReplacementProblem(choice.capacity, discard);
				if (problem !== undefined)
					return Result.fail(new MutationError(problem));
			}
			// Local chest replacement carries stacks that fit, and sprinkler
			// replacement keeps the attachment and its fertilizer inventory.
			// Other replacements that would discard hidden state require one
			// explicit confirmation for the entire batch.
			if (
				!("capacity" in choice) &&
				!("sprinkler" in choice) &&
				action.discardConfirmed !== true &&
				Object.keys(discard).length > 0
			)
				return Result.fail(
					new MutationError(
						"Confirm discarding the replaced objects’ contents.",
					),
				);
		}
		const collision = checkOccupancy(tile, !("crabPot" in choice), index);
		if (collision !== undefined)
			return Result.fail(new MutationError(collision.reason));
		seen.add(key);
	}

	// Construct fresh state per tile. Geometry uses the same writer as Move
	// and Copy so all three agree on the tile anchor and saved pixel box.
	const objects = (farm.objects ??= []);
	const identities =
		inventory && (sourceIndexes.size > 0 || "capacity" in choice)
			? { ...inventory.identities }
			: undefined;
	let nextIdentity = inventory?.nextIdentity ?? 0;
	// Outdoor pots start watered in the Farm's current rain, matching the
	// game's constructor. The legacy rain flag covers older saves.
	const raining =
		document.SaveGame.locationWeather?.find(({ key }) => key === "Default")
			?.value.isRaining ??
		document.SaveGame.isRaining ??
		false;

	for (const tile of action.tiles) {
		const index = sourceIndexes.get(`${tile.x},${tile.y}`);
		const source = index === undefined ? undefined : objects[index]?.value;
		const owner = chestOwnerId(
			placedObjectPath(
				`locations.${action.locationIndex}`,
				index ?? objects.length,
			),
		);
		// Keep the original slot positions when they fit. Only compact if an
		// occupied slot would otherwise fall outside the smaller chest.
		const oldChest =
			"capacity" in choice && source && isMovableChest(source)
				? source
				: undefined;
		const oldItems = oldChest?.items ?? [];
		const compact =
			"capacity" in choice &&
			oldItems.slice(choice.capacity).some((item) => item != null);
		const sourceSlots = Array.from(oldItems.keys()).filter(
			(slot) => !compact || oldItems[slot] != null,
		);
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
							"capacity" in choice
								? "StardewValley.Objects.Chest"
								: "sign" in choice
									? "StardewValley.Objects.Sign"
									: "workbench" in choice
										? "StardewValley.Objects.Workbench"
										: "torch" in choice
											? "StardewValley.Torch"
											: "gardenPot" in choice
												? "StardewValley.Objects.IndoorPot"
												: "crabPot" in choice
													? "StardewValley.Objects.CrabPot"
													: "StardewValley.Object",
						itemId: choice.id,
						name: choice.name,
						type: "crabPot" in choice ? "interactive" : "Crafting",
						category:
							"sprinkler" in choice ? -8 : isSmallFarmObject(choice) ? 0 : -9,
						stack: 1,
						price: choice.price,
						bigCraftable: !isSmallFarmObject(choice),
						setOutdoors: true,
						setIndoors: !("outdoorOnly" in choice),
						canBeSetDown: true,
						canBeGrabbed: !("crabPot" in choice),
						parentSheetIndex: choice.spriteIndex,
						indexInTileSheet: choice.spriteIndex,
						minutesUntilReady: 0,
						readyForHarvest: false,
						...("crabPot" in choice
							? { owner: document.SaveGame.player.UniqueMultiplayerID }
							: {}),
						...("gardenPot" in choice
							? {
									hoeDirt: { state: raining ? 1 : 0 },
									showNextIndex: raining,
								}
							: {}),
						...("capacity" in choice
							? {
									playerChest: true,
									// Both ordinary and big player chests render the chosen color.
									...(oldChest?.playerChoiceColor !== undefined
										? { playerChoiceColor: oldChest.playerChoiceColor }
										: {}),
									specialChestType:
										choice.capacity === 70
											? ("BigChest" as const)
											: ("None" as const),
									// Stardew serializes the starting lid frame as currentLidFrame.
									frameCounter: -1,
									currentLidFrame: choice.spriteIndex + 1,
									lidFrameCount: 5,
									items: sourceSlots
										.slice(0, choice.capacity)
										.map((slot) => oldItems[slot] ?? null),
								}
							: {}),
					};
		// Replacing a sprinkler keeps the complete upgrade, including its
		// nested fertilizer slot and inventory identity at the same path.
		if (
			"sprinkler" in choice &&
			source &&
			source.$type !== "$unknown" &&
			value.$type !== "$unknown"
		) {
			value.heldObject = source.heldObject ?? null;
			value.minutesUntilReady = source.minutesUntilReady ?? 0;
			if (source.SpecialVariable !== undefined)
				value.SpecialVariable = source.SpecialVariable;
		}

		const entry = { key: { X: tile.x, Y: tile.y }, value };
		moveObjectGeometry(entry, tile);
		if (index === undefined) objects.push(entry);
		else objects[index] = entry;

		if (identities) {
			if ("capacity" in choice) {
				// Keep Storage handles paired with their stacks after compaction.
				// New capacity and vacated slots get their own handles.
				const oldIds = identities[owner];
				const ids = [];
				for (let slot = 0; slot < choice.capacity; slot++) {
					const previous = compact ? sourceSlots[slot] : slot;
					ids.push(
						(previous === undefined ? undefined : oldIds?.[previous]) ??
							`item:${++nextIdentity}`,
					);
				}
				identities[owner] = ids;
			} else if (index !== undefined && !("sprinkler" in choice)) {
				// Non-chest replacements discard any outgoing Storage owners.
				delete identities[owner];
				delete identities[`${owner}.heldObject`];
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
			inventory && identities
				? { ...inventory, identities, nextIdentity }
				: inventory,
	});
}
