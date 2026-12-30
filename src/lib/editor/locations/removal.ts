import { Result, Struct } from "effect";

import type { InventoryIdentityState } from "../inventory/inventory-transition.ts";
import type { Location, SaveDocument } from "../session/domain.ts";
import { isKnownLocation } from "../session/saved-types.ts";
import {
	chestOwnerId,
	objectStorageSuffixes,
	placedObjectPath,
} from "../storage/chest-storage.ts";
import { editableFlooringMaterial } from "./flooring.ts";
import type { MapTile } from "./interaction.ts";
import { mapEdit } from "./map-review.ts";
import {
	objectDiscard,
	type ObjectDiscard,
	objectRemovalProblem,
} from "./object-placement.ts";
import { hasIndependentOwnedState } from "./owned-state.ts";
import {
	bushWidth,
	farmFurnitureBounds,
	type readFarmOccupancy,
	sharedChestKey,
} from "./placement.ts";
import {
	issue,
	locationError,
	type LocationProblem,
	namedProblem,
} from "./problems.ts";

/** Selection bounds include both corner tiles. */
export interface TileArea {
	readonly left: number;
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
}

export function areaBetween(first: MapTile, second: MapTile): TileArea {
	return {
		left: Math.min(first.x, second.x),
		top: Math.min(first.y, second.y),
		right: Math.max(first.x, second.x),
		bottom: Math.max(first.y, second.y),
	};
}

export const removalGroups = [
	{ id: "debris", label: "Debris and large obstacles" },
	{ id: "grass", label: "Grass" },
	{ id: "trees", label: "Untapped wild trees" },
	{ id: "fruit-trees", label: "Fruit trees" },
	{ id: "bushes", label: "Saved bushes" },
	{ id: "giant-crops", label: "Giant crops" },
	{ id: "flooring", label: "Flooring" },
	{ id: "objects", label: "Objects" },
] as const;

export type RemovalGroup = (typeof removalGroups)[number]["id"];
type Farm = Parameters<typeof readFarmOccupancy>[0];
type Collection =
	| "objects"
	| "terrainFeatures"
	| "resourceClumps"
	| "largeTerrainFeatures"
	| "furniture";

// IDs in the vanilla WildTrees data. A mod can add a tree using the same
// saved class, so the class alone is insufficient for a removal preset.
export const vanillaWildTreeIds = new Set([
	"1",
	"2",
	"3",
	"6",
	"7",
	"8",
	"9",
	"10",
	"11",
	"12",
	"13",
]);

const fruitTreeIds = new Set([
	"69",
	"628",
	"629",
	"630",
	"631",
	"632",
	"633",
	"835",
]);
const legacyFruitTreeIds = new Set(["0", "1", "2", "3", "4", "5", "7", "8"]);

const vanillaGiantCrops = new Set([
	"Cauliflower",
	"Melon",
	"Pumpkin",
	"Powdermelon",
	"QiFruit",
]);
const legacyGiantCropSprites = new Set([190, 254, 276]);

/** Recognize modern and legacy vanilla tree IDs for outdoor edits. */
export function isVanillaFruitTree({
	treeId,
	treeType,
}: {
	treeId?: string;
	treeType?: string;
}) {
	return treeId !== undefined
		? fruitTreeIds.has(treeId)
		: treeType !== undefined &&
				(legacyFruitTreeIds.has(treeType) || fruitTreeIds.has(treeType));
}

/** Custom textures and unrecognized giant-crop definitions stay protected. */
export function isVanillaGiantCrop({
	id,
	textureName,
	parentSheetIndex,
}: {
	id?: string;
	textureName?: string | null;
	parentSheetIndex?: number;
}) {
	return (
		(textureName == null || textureName === "") &&
		(id !== undefined && id !== ""
			? vanillaGiantCrops.has(id)
			: parentSheetIndex !== undefined &&
				legacyGiantCropSprites.has(parentSheetIndex))
	);
}

export interface RemovalTarget {
	readonly collection: Collection;
	readonly index: number;
	readonly group: RemovalGroup;
	readonly material?: string;
	readonly blockedReason?: LocationProblem;
	readonly itemId?: string;
	readonly discard?: Partial<Record<ObjectDiscard, number>>;
	readonly sharedKey?: string;
	readonly area: TileArea;
}

function sharedEndpoint(value: Parameters<typeof sharedChestKey>[0]) {
	const sharedKey = sharedChestKey(value);
	return sharedKey === undefined ? {} : { sharedKey };
}

/** Project removable records and the reasons protected objects stay put. */
export function readRemovalTargets(farm: Farm): RemovalTarget[] {
	const targets: RemovalTarget[] = [];
	function add(
		collection: Collection,
		index: number,
		group: RemovalGroup,
		x?: number,
		y?: number,
		width = 1,
		height = 1,
		material?: string,
		blockedReason?: LocationProblem,
		itemId?: string,
		impact?: Pick<RemovalTarget, "discard" | "sharedKey">,
	) {
		if (
			x === undefined ||
			y === undefined ||
			![x, y, width, height].every(Number.isInteger) ||
			width < 1 ||
			height < 1
		)
			return;
		targets.push({
			collection,
			index,
			group,
			...(material === undefined ? {} : { material }),
			...(blockedReason === undefined ? {} : { blockedReason }),
			...(itemId === undefined ? {} : { itemId }),
			...impact,
			area: { left: x, top: y, right: x + width - 1, bottom: y + height - 1 },
		});
	}

	// Both saved collections can carry clumps. Use their own anchors and
	// apply the same eligibility and full-footprint rules to either one.
	type Clump = NonNullable<NonNullable<Farm["resourceClumps"]>[number]>;
	function addClump(
		collection: "terrainFeatures" | "resourceClumps",
		index: number,
		value: Clump,
		x: number | undefined,
		y: number | undefined,
	) {
		if (
			value.$type === "$unknown" ||
			(value.modData?.length ?? 0) > 0 ||
			value.width === undefined ||
			value.height === undefined
		)
			return;
		if (value.$type === "StardewValley.TerrainFeatures.GiantCrop") {
			if (isVanillaGiantCrop(value))
				add(collection, index, "giant-crops", x, y, value.width, value.height);
		} else if (
			(value.textureName ?? "") === "" &&
			(value.parentSheetIndex === 600 ||
				value.parentSheetIndex === 602 ||
				value.parentSheetIndex === 672)
		)
			add(collection, index, "debris", x, y, value.width, value.height);
	}

	const occupied = new Set<string>();
	for (const [index, { key, value }] of (farm.objects ?? []).entries()) {
		occupied.add(`${key.X},${key.Y}`);
		// The game's litter category distinguishes these names from resources,
		// forage, machines and storage. Preserve records with attached state.
		if (
			value.$type === "StardewValley.Object" &&
			value.category === -999 &&
			(value.name === "Stone" ||
				value.name === "Twig" ||
				value.name === "Weeds") &&
			value.heldObject == null &&
			(value.modData?.length ?? 0) === 0
		)
			add("objects", index, "debris", key.X, key.Y);
		else {
			// Keep debris in its own category, and retain protected object
			// footprints so the Objects preview can explain why they stay.
			const problem = objectRemovalProblem(value);
			const name =
				value.$type === "$unknown"
					? "Unknown object"
					: (value.name ?? "Object");
			add(
				"objects",
				index,
				"objects",
				key.X,
				key.Y,
				1,
				1,
				undefined,
				problem === undefined
					? undefined
					: namedProblem({ collection: "objects", index, name }, problem),
				value.$type === "$unknown" ? undefined : value.itemId,
				problem === undefined
					? { discard: objectDiscard(value), ...sharedEndpoint(value) }
					: undefined,
			);
		}
	}
	// Furniture is saved separately from placed objects. Use its full
	// collision footprint so partially selected furniture stays in place.
	for (const [index, item] of (farm.furniture ?? []).entries()) {
		if (!item || item.$type === "$unknown") continue;
		const bounds = farmFurnitureBounds(item);
		if (!bounds) continue;
		const name = item.name ?? "Furniture";
		const subject = { collection: "furniture", index, name } as const;
		const problem: LocationProblem | undefined =
			item.$type === "StardewValley.Objects.BedFurniture"
				? {
						kind: "bed",
						subject,
						message: `${name}: Beds need separate removal rules.`,
					}
				: !hasIndependentOwnedState(item)
					? {
							kind: "linkedFurniture",
							subject,
							message: `${name}: Contains custom or linked data.`,
						}
					: undefined;
		// A displayed object lives in heldObject, while tanks and storage
		// furniture save their inventory as a separate list of held items.
		const discard: Partial<Record<ObjectDiscard, number>> = {};
		if (item.heldObject != null) discard["furniture displays"] = 1;
		if (
			item.$type === "StardewValley.Objects.FishTankFurniture" ||
			item.$type === "StardewValley.Objects.StorageFurniture"
		) {
			const count = item.heldItems?.length ?? 0;
			if (count > 0) discard["stored furniture items"] = count;
		}
		add(
			"furniture",
			index,
			"objects",
			bounds.x,
			bounds.y,
			bounds.width,
			bounds.height,
			undefined,
			problem,
			undefined,
			{ discard },
		);
	}

	for (const [index, { key, value }] of (
		farm.terrainFeatures ?? []
	).entries()) {
		if (value.$type === "$unknown" || (value.modData?.length ?? 0) !== 0)
			continue;
		if (value.$type === "StardewValley.TerrainFeatures.Grass")
			add("terrainFeatures", index, "grass", key.X, key.Y);
		// Flooring has its own saved entry, so removing it can leave an object
		// on the same tile intact. Keep materials outside the vanilla catalog.
		if (
			value.$type === "StardewValley.TerrainFeatures.Flooring" &&
			editableFlooringMaterial(value) !== undefined
		)
			add(
				"terrainFeatures",
				index,
				"flooring",
				key.X,
				key.Y,
				1,
				1,
				value.whichFloor,
			);
		// Keep tapped wild trees and any tree sharing its tile with an object.
		if (
			value.$type === "StardewValley.TerrainFeatures.Tree" &&
			value.tapped !== true &&
			value.treeType !== undefined &&
			vanillaWildTreeIds.has(value.treeType) &&
			!occupied.has(`${key.X},${key.Y}`)
		)
			add("terrainFeatures", index, "trees", key.X, key.Y);
		if (
			value.$type === "StardewValley.TerrainFeatures.FruitTree" &&
			value.greenHouseTileTree !== true &&
			isVanillaFruitTree(value) &&
			!occupied.has(`${key.X},${key.Y}`) &&
			hasIndependentOwnedState(value.fruit)
		) {
			// Legacy saves store only a count. Modern saves own the exact items.
			const count =
				value.fruit?.reduce(
					(sum, item) =>
						sum + (item.$type === "$unknown" ? 0 : (item.stack ?? 1)),
					0,
				) ??
				value.fruitsOnTree ??
				0;
			add(
				"terrainFeatures",
				index,
				"fruit-trees",
				key.X,
				key.Y,
				1,
				1,
				undefined,
				undefined,
				undefined,
				count > 0 ? { discard: { "pieces of fruit": count } } : undefined,
			);
		}
		if (
			value.$type === "StardewValley.TerrainFeatures.Bush" &&
			value.inPot !== true &&
			value.townBush !== true &&
			bushWidth(value.size) < 4
		)
			add(
				"terrainFeatures",
				index,
				"bushes",
				key.X,
				key.Y,
				bushWidth(value.size),
			);
		if (
			value.$type === "StardewValley.TerrainFeatures.GiantCrop" ||
			value.$type === "StardewValley.TerrainFeatures.ResourceClump"
		)
			addClump("terrainFeatures", index, value, key.X, key.Y);
	}
	for (const [index, clump] of (farm.resourceClumps ?? []).entries()) {
		if (!clump || clump.$type === "$unknown") continue;
		addClump("resourceClumps", index, clump, clump.tile?.X, clump.tile?.Y);
	}
	for (const [index, bush] of (farm.largeTerrainFeatures ?? []).entries()) {
		if (
			bush?.$type === "StardewValley.TerrainFeatures.Bush" &&
			bush.inPot !== true &&
			bush.townBush !== true &&
			bushWidth(bush.size) < 4 &&
			(bush.modData?.length ?? 0) === 0
		)
			add(
				"largeTerrainFeatures",
				index,
				"bushes",
				bush.tilePosition?.X,
				bush.tilePosition?.Y,
				bushWidth(bush.size),
			);
	}

	return targets;
}

/** Use the same footprint and category rules in the preview and queued command. */
export function planFarmRemoval(
	targets: readonly RemovalTarget[],
	scope: TileArea,
	groups: readonly RemovalGroup[],
	materials?: readonly string[],
	includeProtected = false,
) {
	const singleTile = scope.left === scope.right && scope.top === scope.bottom;
	return targets.filter(({ area, group, material, blockedReason }) => {
		if (
			(!includeProtected && blockedReason !== undefined) ||
			!groups.includes(group) ||
			(group === "flooring" &&
				materials !== undefined &&
				(material === undefined || !materials.includes(material)))
		)
			return false;

		// A direct tile pick can target a whole stump, log, or boulder from
		// any square it covers. A drawn area still skips clipped footprints.
		if (singleTile && group === "debris")
			return (
				scope.left >= area.left &&
				scope.left <= area.right &&
				scope.top >= area.top &&
				scope.top <= area.bottom
			);
		return (
			area.left >= scope.left &&
			area.top >= scope.top &&
			area.right <= scope.right &&
			area.bottom <= scope.bottom
		);
	});
}

/** Count access points across saved maps, including building interiors. */
export function countSharedChestEndpoints(document: SaveDocument) {
	const counts = new Map<string, number>();
	function visit(location: Location | null) {
		if (!isKnownLocation(location)) return;
		for (const { value } of location.objects ?? []) {
			const key = sharedChestKey(value);
			if (key !== undefined) counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		for (const building of location.buildings ?? []) {
			if (building && building.$type !== "$unknown" && building.indoors)
				visit(building.indoors);
		}
	}
	for (const location of document.SaveGame.locations ?? []) visit(location);
	return Object.fromEntries(counts);
}

/** Describe only state lost by this batch and inventories losing their last endpoint. */
export function discardImpact(
	targets: readonly Pick<RemovalTarget, "discard" | "sharedKey">[],
	endpoints?: Readonly<Partial<Record<string, number>>>,
) {
	const owned = new Map<ObjectDiscard, number>();
	const removedEndpoints = new Map<string, number>();
	for (const { discard, sharedKey } of targets) {
		if (discard)
			for (const kind of Struct.keys(discard)) {
				const count = discard[kind];
				if (count !== undefined)
					owned.set(kind, (owned.get(kind) ?? 0) + count);
			}
		if (sharedKey !== undefined)
			removedEndpoints.set(
				sharedKey,
				(removedEndpoints.get(sharedKey) ?? 0) + 1,
			);
	}
	// Compare the whole batch to the world count. Two endpoints selected
	// together can remove all access even if neither is the only endpoint.
	const last = [...removedEndpoints].filter(
		([key, count]) =>
			count >=
			(endpoints && Object.hasOwn(endpoints, key) ? (endpoints[key] ?? 0) : 0),
	);
	return { owned, lastAccess: last.length > 0 };
}

export function describeObjectDiscard(
	targets: readonly Pick<RemovalTarget, "discard" | "sharedKey">[],
	endpoints?: Readonly<Partial<Record<string, number>>>,
): string {
	const { owned, lastAccess } = discardImpact(targets, endpoints);
	const details = [];
	if (owned.size > 0) {
		const summary = [...owned].map(([kind, count]) => {
			if (count !== 1) return `${count} ${kind}`;
			// Labels with an irregular ending or a plural inside the phrase
			// need an explicit singular. The remaining labels end in "s".
			if (kind === "units of fertilizer") return "1 unit of fertilizer";
			if (kind === "pieces of fruit") return "1 piece of fruit";
			if (kind === "machine batches") return "1 machine batch";
			return `1 ${kind.slice(0, -1)}`;
		});
		details.push(`This will discard ${summary.join(", ")}.`);
	}
	if (lastAccess)
		details.push(
			"This removes the last placed access point for shared storage. Its contents stay in the save.",
		);
	return details.join(" ");
}

export interface RemoveFarmObstacles {
	readonly type: "farm-obstacles-remove";
	readonly locationIndex: number;
	readonly scope: TileArea;
	readonly groups: readonly RemovalGroup[];
	readonly materials?: readonly string[];
	readonly discardConfirmed?: boolean;
}

export function applyFarmRemoval(
	document: SaveDocument,
	action: RemoveFarmObstacles,
	inventory?: InventoryIdentityState,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm")
		return Result.fail(locationError(issue("farmGone")));

	const targets = planFarmRemoval(
		readRemovalTargets(farm),
		action.scope,
		action.groups,
		action.materials,
	);
	if (targets.length === 0)
		return Result.fail(locationError(issue("noRemoval")));
	// Confirm once when the edit discards state that the map does not show.
	// Shared inventory survives endpoint removal, so confirm when the batch
	// removes its last known access point.
	if (
		action.discardConfirmed !== true &&
		describeObjectDiscard(
			targets,
			targets.some(({ sharedKey }) => sharedKey !== undefined)
				? countSharedChestEndpoints(document)
				: undefined,
		) !== ""
	)
		return Result.fail(locationError(issue("confirmRemoval")));

	const indices = (collection: Collection) =>
		new Set(
			targets
				.filter((target) => target.collection === collection)
				.map(({ index }) => index),
		);
	const removedObjects = indices("objects");
	if (farm.objects && removedObjects.size > 0) {
		const path = `locations.${action.locationIndex}`;
		const oldIds = inventory?.identities;
		const identities = oldIds ? { ...oldIds } : undefined;
		const remaining = farm.objects.filter(
			(_, index) => !removedObjects.has(index),
		);
		// Storage keys contain dictionary positions. First clear just the moved
		// keys, then copy each surviving handle from the original dictionary.
		if (identities && oldIds) {
			for (const index of farm.objects.keys()) {
				const objectPath = placedObjectPath(path, index);
				for (const suffix of objectStorageSuffixes)
					delete identities[chestOwnerId(objectPath + suffix)];
			}
			let next = 0;
			for (const index of farm.objects.keys()) {
				if (removedObjects.has(index)) continue;
				for (const suffix of objectStorageSuffixes) {
					const before = chestOwnerId(placedObjectPath(path, index) + suffix);
					const after = chestOwnerId(placedObjectPath(path, next) + suffix);
					const ids = oldIds[before];
					if (ids) identities[after] = ids;
				}
				next++;
			}
			if (inventory) inventory = { ...inventory, identities };
		}
		farm.objects = remaining;
	}
	// Furniture inventories are embedded in the fixture and have no separate
	// Storage handles. Filtering this list keeps all other dictionaries intact.
	const removedFurniture = indices("furniture");
	if (farm.furniture && removedFurniture.size > 0)
		farm.furniture = farm.furniture.filter(
			(_, index) => !removedFurniture.has(index),
		);

	const removedTerrain = indices("terrainFeatures");
	if (farm.terrainFeatures && removedTerrain.size > 0)
		farm.terrainFeatures = farm.terrainFeatures.filter(
			(_, index) => !removedTerrain.has(index),
		);
	const removedClumps = indices("resourceClumps");
	if (farm.resourceClumps && removedClumps.size > 0)
		farm.resourceClumps = farm.resourceClumps.filter(
			(_, index) => !removedClumps.has(index),
		);

	const removedLargeTerrain = indices("largeTerrainFeatures");
	if (farm.largeTerrainFeatures && removedLargeTerrain.size > 0)
		farm.largeTerrainFeatures = farm.largeTerrainFeatures.filter(
			(_, index) => !removedLargeTerrain.has(index),
		);

	// Describe what was actually removed, even if a selected group had no matches.
	const removal = targets.every(({ group }) => group === "objects")
		? "remove-objects"
		: targets.every(({ group }) => group === "flooring")
			? "remove-flooring"
			: targets.some(({ group }) => group === "flooring")
				? "remove-mixed"
				: "remove-obstacles";
	return Result.succeed({
		label:
			removal === "remove-objects"
				? `Remove ${targets.length} farm objects`
				: removal === "remove-flooring"
					? `Remove ${targets.length} flooring ${targets.length === 1 ? "tile" : "tiles"}`
					: removal === "remove-mixed"
						? "Remove farm obstacles and flooring"
						: `Remove ${targets.length} farm obstacles`,
		description: mapEdit(removal, targets.length),
		review: "standalone" as const,
		inventory,
	});
}
