import { Result } from "effect";

import type { SaveDocument } from "./domain.ts";
import { inventoryContainers } from "./inventory-containers.ts";
import type { InventoryIdentityState } from "./inventory-transition.ts";
import {
	buildingDestinationTiles,
	describeGroupMoveBuilding,
} from "./location-building-move.ts";
import { flooringMaterialName } from "./location-flooring.ts";
import type { MapTile } from "./location-interaction.ts";
import type { LocationMap } from "./location-map.ts";
import { fenceChoices } from "./location-object-placement.ts";
import {
	bushWidth,
	farmFurnitureBounds,
	farmMapAllowsPlacement,
	type FarmOccupancy,
	farmOccupancyProblem,
	isMovableChest,
	moveObjectGeometry,
	readFarmOccupancy,
	type SavedObject,
} from "./location-placement.ts";
import { type TileArea, vanillaWildTreeIds } from "./location-removal.ts";
import { readSoilState } from "./location-soil.ts";
import type { TerrainMarker } from "./location-terrain.ts";
import { MutationError } from "./mutation-error.ts";
import { record } from "./plain-data.ts";

export interface FarmMoveMember extends MapTile {
	readonly kind:
		| "object"
		| "building"
		| "flooring"
		| "soil"
		| "tree"
		| "terrain"
		| "large-terrain"
		| "clump"
		| "furniture";
	readonly index: number;
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly doors?: readonly MapTile[] | undefined;
	readonly moveReason?: string | undefined;
	readonly allowsFlooring?: boolean;
	readonly bareSoil?: boolean;
	readonly grass?: boolean;
	readonly sprinkler?: boolean;
	readonly sharedStorage?: boolean;
	readonly giantCrop?: boolean;
	readonly companion?: { kind: "object" | "tree"; index: number };
	readonly fruitTree?: "young" | "mature";
	readonly copyable?: boolean;
}

export type FarmGroupOperation = "move" | "copy";

export type EditFarmGroup = (
	| { readonly type: "farm-group-move" }
	| { readonly type: "farm-group-copy" }
) & {
	readonly locationIndex: number;
	readonly sources: readonly Pick<
		FarmMoveMember,
		"kind" | "index" | "x" | "y"
	>[];
	readonly anchor: MapTile;
	readonly destination: MapTile;
};

function isFarmTapper(value: SavedObject) {
	return (
		value.$type === "StardewValley.Object" &&
		value.bigCraftable === true &&
		(value.itemId === "105" || value.itemId === "264")
	);
}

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

function isFarmSprinkler(value: SavedObject) {
	return (
		(value.$type === "StardewValley.Object" ||
			value.$type === "StardewValley.Objects.ColoredObject") &&
		value.bigCraftable !== true &&
		(value.itemId === "599" || value.itemId === "621" || value.itemId === "645")
	);
}

function isFarmJukebox(value: SavedObject) {
	return (
		value.$type === "StardewValley.Objects.MiniJukebox" &&
		value.itemId === "209"
	);
}

// These subclasses keep their input, output, or display state on the record.
function isStandaloneObjectSubclass(value: SavedObject) {
	// Confirm both class and ID. Some classes can carry modded definitions
	// with location requirements that this editor does not know about.
	return (
		(value.$type === "StardewValley.Objects.WoodChipper" &&
			value.itemId === "211") ||
		(value.$type === "StardewValley.Objects.Sign" &&
			(value.itemId === "37" ||
				value.itemId === "38" ||
				value.itemId === "39")) ||
		(value.$type === "StardewValley.Objects.Phone" && value.itemId === "214") ||
		(value.$type === "StardewValley.Objects.Workbench" &&
			value.itemId === "208") ||
		(value.$type === "StardewValley.Objects.IndoorPot" &&
			value.itemId === "62" &&
			value.hoeDirt?.crop == null &&
			value.bush == null &&
			value.heldObject == null)
	);
}

/** A placed endpoint can share team storage without owning any item slots. */
function isSharedFarmChest(value: SavedObject) {
	if (
		value.$type !== "StardewValley.Objects.Chest" ||
		value.playerChest !== true ||
		value.fridge === true ||
		value.giftbox === true ||
		(value.modData?.length ?? 0) > 0 ||
		value.items?.some((item) => item != null) === true
	)
		return false;

	const special = value.specialChestType;
	if (special === "JunimoChest") return value.itemId === "256";
	// An explicit team inventory ID also works on ordinary player chests.
	// Shipping and automation variants have additional placement rules.
	return (
		value.globalInventoryId != null &&
		value.globalInventoryId !== "" &&
		(special === undefined || special === "None" || special === "BigChest")
	);
}

/** Accept placed records whose existing state travels with their tile anchor. */
export function isMovableFarmObject(value: SavedObject) {
	if (value.$type === "$unknown" || (value.modData?.length ?? 0) > 0)
		return false;

	// Ordinary objects and machines carry their contents and processing state
	// in the record. Tappers instead rely on the tree at the source tile.
	if (
		value.$type === "StardewValley.Object" ||
		value.$type === "StardewValley.Objects.ColoredObject"
	)
		return !(
			value.bigCraftable === true &&
			(value.itemId === "105" || value.itemId === "264")
		);
	if (value.$type === "StardewValley.Torch") return true;
	if (isStandaloneObjectSubclass(value) || isFarmJukebox(value))
		return hasIndependentCopyState(value);
	if (value.$type === "StardewValley.Fence") {
		// A fence can carry a vanilla torch at its own tile. Other attachments
		// may have separate placement rules.
		return (
			(value.itemId === "325" ||
				fenceChoices.some(({ id }) => id === value.itemId)) &&
			(value.heldObject == null ||
				(value.heldObject.$type === "StardewValley.Torch" &&
					(value.heldObject.modData?.length ?? 0) === 0))
		);
	}
	return isMovableChest(value) || isSharedFarmChest(value);
}

type Farm = Parameters<typeof readFarmOccupancy>[0];

// Vanilla stand-alone production machines whose processing state is saved with
// the object. Same-farm copies of weather and proximity machines keep their
// current batch, and the game evaluates future batches at the new location.
const copyableMachines = new Set([
	"9",
	"10",
	"231",
	"MushroomLog",
	"90",
	"114",
	"17",
	"13",
	"265",
	"12",
	"15",
	"16",
	"20",
	"24",
	"19",
	"158",
	"21",
	"25",
	"182",
	"154",
	"117",
	"246",
	"128",
	"BaitMaker",
	"Dehydrator",
	"HeavyFurnace",
	"Anvil",
	"FishSmoker",
	"DeluxeWormBin",
]);

// These vanilla decorations have no location-owned production or counters.
const copyableDecor = new Set([
	"8",
	"31",
	"34",
	"36",
	"47",
	"48",
	"83",
	"84",
	"94",
	"110",
	"113",
	"126",
	"136",
	"137",
	"138",
	"139",
	"140",
	"167",
	"184",
	"188",
	"192",
	"196",
	"200",
	"204",
	"TextSign",
]);

function isCopyableFarmObject(value: SavedObject) {
	// Only a top-level chest may add another endpoint. A shared chest nested
	// inside another copied record still fails the owned-state check.
	if (isSharedFarmChest(value)) return true;
	if (!isMovableFarmObject(value) || !hasIndependentCopyState(value))
		return false;
	if (
		value.$type === "StardewValley.Torch" ||
		value.$type === "StardewValley.Fence" ||
		isMovableChest(value) ||
		isStandaloneObjectSubclass(value) ||
		isFarmSprinkler(value) ||
		isFarmJukebox(value)
	)
		return true;
	if (
		value.$type !== "StardewValley.Object" &&
		value.$type !== "StardewValley.Objects.ColoredObject"
	)
		return false;
	if (value.bigCraftable !== true) return value.itemId === "746";
	return (
		value.itemId !== undefined &&
		(copyableDecor.has(value.itemId) || copyableMachines.has(value.itemId))
	);
}

function hasIndependentCopyState(value: unknown): boolean {
	if (Array.isArray(value)) return value.every(hasIndependentCopyState);
	if (!record(value)) return true;
	if (
		value["$type"] === "$unknown" ||
		(Array.isArray(value["modData"]) && value["modData"].length > 0)
	)
		return false;
	if (value["$type"] === "StardewValley.Objects.Chest") {
		const shared = value["globalInventoryId"];
		const special = value["specialChestType"];
		if (
			(shared != null && shared !== "") ||
			(special != null &&
				special !== "" &&
				special !== "None" &&
				special !== "BigChest")
		)
			return false;
	}
	return Object.values(value).every(hasIndependentCopyState);
}

/** Identify saved records involved in an area move, including unsupported members. */
type GroundFeature = NonNullable<Farm["terrainFeatures"]>[number]["value"];
const vanillaClumpSprites = new Set([
	148, 600, 602, 622, 672, 752, 754, 756, 758,
]);
const vanillaGiantCrops = new Set([
	"Cauliflower",
	"Melon",
	"Pumpkin",
	"Powdermelon",
	"QiFruit",
]);
const legacyGiantCropSprites = new Set([190, 254, 276]);

/** Match vanilla terrain records while retaining their saved collision dimensions. */
function groundMoveMember(
	value: GroundFeature,
	kind: "terrain" | "large-terrain" | "clump",
	index: number,
	x: number | undefined,
	y: number | undefined,
): FarmMoveMember | undefined {
	if (x === undefined || y === undefined) return undefined;
	let name: string;
	let width = 1;
	let height = 1;
	let known: boolean;
	const giant = value.$type === "StardewValley.TerrainFeatures.GiantCrop";
	const grass = value.$type === "StardewValley.TerrainFeatures.Grass";
	if (grass) {
		name = "Grass";
		const type = value.grassType ?? 1;
		known = Number.isInteger(type) && type >= 1 && type <= 7;
	} else if (value.$type === "StardewValley.TerrainFeatures.Bush") {
		name = "Bush";
		width = bushWidth(value.size);
		known = width < 4 && value.inPot !== true && value.townBush !== true;
	} else if (
		giant ||
		value.$type === "StardewValley.TerrainFeatures.ResourceClump"
	) {
		if (
			value.width === undefined ||
			value.height === undefined ||
			![value.width, value.height].every(
				(size) => Number.isInteger(size) && size > 0 && size <= 110,
			)
		)
			return undefined;
		width = value.width;
		height = value.height;
		name = giant ? "Giant crop" : "Large obstacle";
		known =
			(value.textureName == null || value.textureName === "") &&
			(giant && value.id !== undefined && value.id !== ""
				? vanillaGiantCrops.has(value.id)
				: value.parentSheetIndex !== undefined &&
					(giant ? legacyGiantCropSprites : vanillaClumpSprites).has(
						value.parentSheetIndex,
					));
	} else {
		return undefined;
	}
	const supported = known && hasIndependentCopyState(value);
	return {
		kind,
		index,
		x,
		y,
		name,
		width,
		height,
		...(grass ? { grass: true } : {}),
		...(giant ? { giantCrop: true } : {}),
		copyable: supported,
		moveReason: supported
			? undefined
			: "This terrain has unsupported saved data.",
	};
}

export function readFarmMoveMembers(farm: Farm): FarmMoveMember[] {
	const members: FarmMoveMember[] = [];
	for (const [index, building] of (farm.buildings ?? []).entries()) {
		const marker = describeGroupMoveBuilding(building, index);
		if (marker) {
			// Residents are independent records. Validate the contents that will
			// actually be copied, and only clone detached vanilla coop interiors.
			const indoor =
				building && building.$type !== "$unknown"
					? building.indoors
					: undefined;
			const copyable =
				marker.moveReason === undefined &&
				["Coop", "Big Coop", "Deluxe Coop"].includes(marker.name) &&
				indoor?.$type === "StardewValley.AnimalHouse" &&
				(building?.nonInstancedIndoorsName == null ||
					building.nonInstancedIndoorsName === "") &&
				(indoor.buildings?.length ?? 0) === 0 &&
				(indoor.characters?.length ?? 0) === 0 &&
				hasIndependentCopyState(indoor.objects) &&
				hasIndependentCopyState(indoor.furniture) &&
				hasIndependentCopyState(indoor.terrainFeatures) &&
				hasIndependentCopyState(building?.buildingChests) &&
				(indoor.modData?.length ?? 0) === 0;
			members.push({ ...marker, kind: "building", copyable });
		}
	}
	// Resolve tapper/tree dependencies by their shared dictionary coordinate.
	// Both records still have separate identities and must be in the command.
	const tapperAt = new Map<string, number>();
	const tappedTreeAt = new Map<string, number>();
	for (const [index, { key, value }] of (farm.objects ?? []).entries())
		if (isFarmTapper(value)) tapperAt.set(`${key.X},${key.Y}`, index);
	for (const [index, { key, value }] of (farm.terrainFeatures ?? []).entries())
		if (
			value.$type === "StardewValley.TerrainFeatures.Tree" &&
			value.tapped === true
		)
			tappedTreeAt.set(`${key.X},${key.Y}`, index);
	for (const [index, { key, value }] of (farm.objects ?? []).entries()) {
		if (key.X === undefined || key.Y === undefined) continue;
		const name =
			value.$type === "$unknown" ? "Unknown object" : (value.name ?? "Object");
		const isTapper = isFarmTapper(value);
		const treeIndex = isTapper
			? tappedTreeAt.get(`${key.X},${key.Y}`)
			: undefined;
		const attached = treeIndex !== undefined && hasIndependentCopyState(value);
		members.push({
			kind: "object",
			index,
			name,
			x: key.X,
			y: key.Y,
			width: 1,
			height: 1,
			...(treeIndex === undefined
				? {}
				: { companion: { kind: "tree" as const, index: treeIndex } }),
			copyable: attached || isCopyableFarmObject(value),
			...(isSharedFarmChest(value) ? { sharedStorage: true } : {}),
			...(isFarmSprinkler(value) ? { sprinkler: true } : {}),
			moveReason:
				attached || isMovableFarmObject(value)
					? undefined
					: "This object needs its current location or has unsupported saved data.",
		});
	}
	for (const [index, { key, value }] of (
		farm.terrainFeatures ?? []
	).entries()) {
		if (key.X === undefined || key.Y === undefined) continue;
		if (value.$type === "StardewValley.TerrainFeatures.HoeDirt") {
			// A crop belongs to its soil record and follows that record wherever
			// it goes. Special soil or custom payloads can depend on this tile.
			const soil = readSoilState(value);
			const supported =
				(soil.moisture === 0 || soil.moisture === 1) &&
				hasIndependentCopyState(value);
			members.push({
				kind: "soil",
				index,
				name: soil.planted ? "Planted soil" : "Tilled soil",
				bareSoil: !soil.planted,
				x: key.X,
				y: key.Y,
				width: 1,
				height: 1,
				copyable: supported,
				moveReason: supported
					? undefined
					: "This soil has unsupported saved data.",
			});
			continue;
		}
		if (
			value.$type === "StardewValley.TerrainFeatures.Tree" ||
			value.$type === "StardewValley.TerrainFeatures.FruitTree"
		) {
			const fruit = value.$type === "StardewValley.TerrainFeatures.FruitTree";
			const tapper = tapperAt.get(`${key.X},${key.Y}`);
			const known = fruit
				? value.treeId !== undefined
					? fruitTreeIds.has(value.treeId)
					: value.treeType !== undefined &&
						(legacyFruitTreeIds.has(value.treeType) ||
							fruitTreeIds.has(value.treeType))
				: value.treeType !== undefined &&
					vanillaWildTreeIds.has(value.treeType);
			const supported =
				known &&
				hasIndependentCopyState(value) &&
				(fruit
					? value.greenHouseTileTree !== true
					: value.isTemporaryGreenRainTree !== true &&
						(value.tapped === true) === (tapper !== undefined));
			members.push({
				kind: "tree",
				index,
				name: fruit
					? "Fruit tree"
					: tapper !== undefined
						? "Tapped tree"
						: "Wild tree",
				x: key.X,
				y: key.Y,
				width: 1,
				height: 1,
				copyable: supported,
				moveReason: supported
					? undefined
					: "This tree has unsupported saved data or attachments.",
				...(fruit
					? {
							fruitTree:
								(value.daysUntilMature ?? (value.growthStage === 4 ? 0 : 1)) > 0
									? ("young" as const)
									: ("mature" as const),
						}
					: {}),
				...(!fruit && tapper !== undefined
					? { companion: { kind: "object" as const, index: tapper } }
					: {}),
			});
			continue;
		}
		const ground = groundMoveMember(value, "terrain", index, key.X, key.Y);
		if (ground) members.push(ground);
		if (value.$type !== "StardewValley.TerrainFeatures.Flooring") continue;
		const name = flooringMaterialName(value.whichFloor);
		members.push({
			kind: "flooring",
			index,
			name: name ?? "Flooring",
			x: key.X,
			y: key.Y,
			width: 1,
			height: 1,
			copyable: name !== undefined && (value.modData?.length ?? 0) === 0,
			moveReason:
				name === undefined || (value.modData?.length ?? 0) > 0
					? "This flooring has unsupported saved data."
					: undefined,
		});
	}
	for (const [index, clump] of (farm.resourceClumps ?? []).entries()) {
		if (!clump || clump.$type === "$unknown") continue;
		const member = groundMoveMember(
			clump,
			"clump",
			index,
			clump.tile?.X,
			clump.tile?.Y,
		);
		if (member) members.push(member);
	}
	for (const [index, bush] of (farm.largeTerrainFeatures ?? []).entries()) {
		if (!bush || bush.$type === "$unknown") continue;
		const member = groundMoveMember(
			bush,
			"large-terrain",
			index,
			bush.tilePosition?.X,
			bush.tilePosition?.Y,
		);
		if (member) members.push(member);
	}
	for (const [index, item] of (farm.furniture ?? []).entries()) {
		if (!item || item.$type === "$unknown") continue;
		const bounds = farmFurnitureBounds(item);
		if (bounds)
			members.push({
				...bounds,
				kind: "furniture",
				index,
				name: item.name ?? "Furniture",
				// Furniture contents belong to the fixture. Beds are held back
				// because sleeping arrangements can refer to their placement.
				copyable:
					item.$type !== "StardewValley.Objects.BedFurniture" &&
					hasIndependentCopyState(item),
				moveReason:
					(item.modData?.length ?? 0) > 0
						? "This furniture has custom saved data."
						: undefined,
			});
	}
	return members;
}

/** Account for the selection before a destination is chosen. */
export function summarizeFarmGroupSelection(
	scope: TileArea | "farm",
	members: readonly FarmMoveMember[],
	terrain: readonly TerrainMarker[],
	occupancyIncomplete: boolean,
) {
	// A touched footprint participates as a whole, even if its anchor is outside
	// the selection. Terrain uses the same bounds as the map's terrain markers.
	const touches = ({
		x,
		y,
		width,
		height,
	}: MapTile & { width: number; height: number }) =>
		scope === "farm" ||
		(x <= scope.right &&
			x + width - 1 >= scope.left &&
			y <= scope.bottom &&
			y + height - 1 >= scope.top);
	const selected = members.filter(touches);
	// Count saved records separately from tiles so a whole building still
	// counts once and a path under a chest counts as a separate record.
	const counts = {
		object: 0,
		building: 0,
		flooring: 0,
		soil: 0,
		tree: 0,
		terrain: 0,
		"large-terrain": 0,
		clump: 0,
		furniture: 0,
	};
	for (const member of selected) counts[member.kind] += 1;
	// Match the saved record identity so unsupported cosmetic plants stay
	// visible even though they use the same map art category as grass.
	const travellingTerrain = new Set(
		selected.flatMap(({ kind, index }) => {
			if (kind === "clump") return [`clump:${index}`];
			if (kind === "large-terrain") return [`bush:${index}`];
			if (
				kind === "flooring" ||
				kind === "soil" ||
				kind === "tree" ||
				kind === "terrain"
			)
				return [`terrain:${index}`];
			return [];
		}),
	);
	const staying = new Map<string, number>();
	for (const marker of terrain)
		if (!travellingTerrain.has(marker.id) && touches(marker))
			staying.set(marker.label, (staying.get(marker.label) ?? 0) + 1);

	const selectedIds = new Set(
		selected.map(({ kind, index }) => `${kind}:${index}`),
	);
	function operationSummary(operation: FarmGroupOperation) {
		// An unsupported member blocks the entire operation. List each distinct
		// reason once so a large selection does not repeat the same explanation.
		const problems = new Set<string>();
		if (occupancyIncomplete)
			problems.add("Some saved records have unknown footprints.");
		for (const member of selected) {
			const problem = farmGroupMemberProblem(member, operation, selectedIds);
			if (problem !== undefined) problems.add(problem);
		}
		return { count: problems.size === 0 ? selected.length : 0, problems };
	}

	return {
		members: selected,
		counts,
		staying,
		move: operationSummary("move"),
		copy: operationSummary("copy"),
	};
}

/** Translate every saved footprint, including door approaches, by the same offset. */
export function farmMoveCells(
	members: readonly FarmMoveMember[],
	anchor: MapTile,
	destination: MapTile,
) {
	return members.flatMap((member) => {
		const point = {
			x: member.x + destination.x - anchor.x,
			y: member.y + destination.y - anchor.y,
		};
		const cells = buildingDestinationTiles(member, point);
		return cells.map((cell) => ({ ...cell, member }));
	});
}

/** Report the first member that prevents the whole selection from being edited. */
export function farmGroupSourceProblem(
	members: readonly FarmMoveMember[],
	operation: FarmGroupOperation,
) {
	const ids = new Set(members.map(({ kind, index }) => `${kind}:${index}`));
	for (const member of members) {
		const problem = farmGroupMemberProblem(member, operation, ids);
		if (problem !== undefined) return problem;
	}
	return undefined;
}

function farmGroupMemberProblem(
	member: FarmMoveMember,
	operation: FarmGroupOperation,
	ids: ReadonlySet<string>,
) {
	if (member.moveReason !== undefined)
		return `${member.name}: ${member.moveReason}`;
	if (operation === "copy" && member.copyable !== true)
		return `${member.name} is not supported by Copy.`;
	const companion = member.companion;
	if (companion && !ids.has(`${companion.kind}:${companion.index}`))
		return `${member.name} must travel with its ${companion.kind === "tree" ? "tree" : "tapper"}.`;
	return undefined;
}

/** Check every destination cell while retaining the first reason for atomic Apply. */
export function previewFarmGroupMove(
	members: readonly FarmMoveMember[],
	anchor: MapTile,
	destination: MapTile,
	occupancy: FarmOccupancy,
	map?: Pick<
		LocationMap,
		"width" | "height" | "placement" | "buildable" | "diggable" | "noSprinklers"
	>,
	operation: FarmGroupOperation = "move",
) {
	const blockedTiles = new Set<string>();
	if (
		![anchor.x, anchor.y, destination.x, destination.y].every(Number.isInteger)
	)
		return { problem: "Choose a valid destination tile.", blockedTiles };
	if (anchor.x === destination.x && anchor.y === destination.y)
		return { problem: "Choose a different destination.", blockedTiles };
	const sourceProblem = farmGroupSourceProblem(members, operation);
	if (sourceProblem !== undefined)
		return { problem: sourceProblem, blockedTiles };

	// A move vacates its own footprints. Copy leaves every source in place.
	const ids = new Set(
		operation === "move"
			? members.map(({ kind, index }) => `${kind}:${index}`)
			: [],
	);

	const remaining = {
		...occupancy,
		blocked: occupancy.blocked.filter(
			({
				objectIndex,
				buildingIndex,
				terrainIndex,
				furnitureIndex,
				clumpIndex,
				largeTerrainIndex,
			}) =>
				!ids.has(`object:${objectIndex}`) &&
				!ids.has(`building:${buildingIndex}`) &&
				!ids.has(`flooring:${terrainIndex}`) &&
				!ids.has(`soil:${terrainIndex}`) &&
				!ids.has(`tree:${terrainIndex}`) &&
				!ids.has(`terrain:${terrainIndex}`) &&
				!ids.has(`clump:${clumpIndex}`) &&
				!ids.has(`large-terrain:${largeTerrainIndex}`) &&
				!ids.has(`furniture:${furnitureIndex}`),
		),
	};
	// Flooring is its own layer. It can move underneath objects or furniture
	// already at the destination, while other terrain and structures block it.
	const floorOccupancy = {
		...remaining,
		blocked: remaining.blocked.filter(
			({ objectIndex, furnitureIndex }) =>
				objectIndex === undefined && furnitureIndex === undefined,
		),
	};
	const claimed = new Map<
		string,
		{
			solid: FarmMoveMember | null;
			door: boolean;
			floor: boolean;
			blocksFloor: boolean;
			paired: boolean;
		}
	>();
	// Destination decorations use tile coordinates rather than member IDs.
	// If two records land on a blocked tile, both get the same red overlay.
	let firstProblem: string | undefined;
	function markBlocked(key: string, reason: string) {
		blockedTiles.add(key);
		firstProblem ??= reason;
	}

	const cells = farmMoveCells(members, anchor, destination);
	for (const cell of cells) {
		const { x, y, door, member } = cell;
		const key = `${x},${y}`;
		const label = door ? `${member.name} door approach` : member.name;
		if (
			!Number.isInteger(x) ||
			!Number.isInteger(y) ||
			x < 0 ||
			y < 0 ||
			x >= (map?.width ?? 110) ||
			y >= (map?.height ?? 110)
		) {
			markBlocked(key, `${label} must fit on the farm.`);
			continue;
		}
		const buildingTile = member.kind === "building" && !door;
		const soil = member.kind === "soil";
		const terrainBlocksFloor =
			soil ||
			member.kind === "tree" ||
			member.kind === "terrain" ||
			member.kind === "large-terrain" ||
			member.kind === "clump";
		// Cultivated soil needs the same ground the Till tool can use.
		const placementMask = soil
			? map?.diggable
			: buildingTile
				? map?.buildable
				: map?.placement;
		if (map && !farmMapAllowsPlacement(map, cell, placementMask))
			markBlocked(key, `${label} at (${x}, ${y}) is blocked by the farm map.`);
		if (
			map &&
			member.sprinkler === true &&
			map.noSprinklers.has(y * map.width + x)
		)
			markBlocked(key, `Sprinklers are blocked at (${x}, ${y}).`);
		const floor = member.kind === "flooring";
		const problem = farmOccupancyProblem(
			floor ? floorOccupancy : remaining,
			cell,
			undefined,
			!floor &&
				!terrainBlocksFloor &&
				(!buildingTile || member.allowsFlooring === true),
		);
		if (problem !== undefined) markBlocked(key, `${label}: ${problem}`);

		// Open door approaches may share paths or another approach. Buildings
		// and flooring still use the same collision rule as separate moves.
		const prior = claimed.get(key) ?? {
			solid: null,
			door: false,
			floor: false,
			blocksFloor: false,
			paired: false,
		};
		const blocksFloor =
			terrainBlocksFloor || (buildingTile && member.allowsFlooring !== true);
		const solid = floor || door ? null : member;
		// Only the verified tapper pair may share a tree's tile. An object
		// already on bare soil or grass can keep its layer. Giant crops
		// form on top of bare soil, so both saved records travel together.
		const previousSolid = prior.solid;
		const sharesExistingGround =
			previousSolid !== null &&
			((member.kind === "object" &&
				(previousSolid.bareSoil === true || previousSolid.grass === true)) ||
				((member.bareSoil === true || member.grass === true) &&
					previousSolid.kind === "object") ||
				(member.giantCrop === true && previousSolid.bareSoil === true) ||
				(member.bareSoil === true && previousSolid.giantCrop === true));
		const sharesTapper =
			previousSolid !== null &&
			member.companion?.kind === previousSolid.kind &&
			member.companion?.index === previousSolid.index &&
			previousSolid.companion?.kind === member.kind &&
			previousSolid.companion?.index === member.index;
		const sharesTile = !prior.paired && (sharesExistingGround || sharesTapper);
		if (
			floor
				? prior.floor || prior.blocksFloor
				: (prior.solid !== null && !sharesTile) ||
					(!door && prior.door) ||
					(blocksFloor && prior.floor)
		)
			markBlocked(key, `${label} overlaps the moving group at (${x}, ${y}).`);
		claimed.set(key, {
			solid: solid ?? prior.solid,
			paired: prior.paired || sharesTile,
			floor: prior.floor || floor,
			door: prior.door || door,
			blocksFloor: prior.blocksFloor || blocksFloor,
		});
	}
	// Check young fruit trees against the final arrangement. Bare soil may
	// surround them, and a second fruit tree needs at least three tiles of
	// separation on one axis. Mature trees no longer need growth space.
	if (members.some(({ fruitTree }) => fruitTree === "young")) {
		const growthOccupancy = {
			...remaining,
			blocked: remaining.blocked.filter(
				({ terrainKind }) => terrainKind !== "bare-soil",
			),
		};
		const existingFruit = new Set(
			remaining.blocked.flatMap(({ terrainKind, x, y }) =>
				terrainKind === "fruit-tree" ? [`${x},${y}`] : [],
			),
		);
		for (const { x, y, member } of cells) {
			if (member.fruitTree !== "young" || blockedTiles.has(`${x},${y}`))
				continue;
			let obstructed = false;
			for (let dy = -2; dy <= 2 && !obstructed; dy++)
				for (let dx = -2; dx <= 2 && !obstructed; dx++) {
					if (dx === 0 && dy === 0) continue;
					const tile = { x: x + dx, y: y + dy };
					const key = `${tile.x},${tile.y}`;
					const neighbor = claimed.get(key);
					if (
						existingFruit.has(key) ||
						neighbor?.solid?.fruitTree !== undefined
					)
						obstructed = true;
					else if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1)
						obstructed =
							(neighbor?.solid != null && neighbor.solid.bareSoil !== true) ||
							neighbor?.paired === true ||
							neighbor?.floor === true ||
							farmOccupancyProblem(growthOccupancy, tile) !== undefined;
				}
			if (obstructed)
				markBlocked(
					`${x},${y}`,
					`Fruit tree at (${x}, ${y}) needs clear ground around it to grow.`,
				);
		}
	}
	return { problem: firstProblem, blockedTiles };
}

/** Apply uses the same validator as the overlay and rejects any blocked cell. */
export function farmGroupMoveProblem(
	...request: Parameters<typeof previewFarmGroupMove>
) {
	return previewFarmGroupMove(...request).problem;
}

export function applyFarmGroupEdit(
	document: SaveDocument,
	action: EditFarmGroup,
	inventory?: InventoryIdentityState,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		action.sources.length === 0
	)
		return Result.fail(
			new MutationError("No supported farm records in the selection."),
		);
	const available = new Map(
		readFarmMoveMembers(farm).map((member) => [
			`${member.kind}:${member.index}`,
			member,
		]),
	);
	const members: FarmMoveMember[] = [];
	for (const source of action.sources) {
		const key = `${source.kind}:${source.index}`;
		const member = available.get(key);
		if (!member || member.x !== source.x || member.y !== source.y)
			return Result.fail(
				new MutationError("A selected record is no longer available."),
			);
		available.delete(key);
		members.push(member);
	}
	const copying = action.type === "farm-group-copy";
	const problem = farmGroupMoveProblem(
		members,
		action.anchor,
		action.destination,
		readFarmOccupancy(farm),
		undefined,
		copying ? "copy" : "move",
	);
	if (problem !== undefined) return Result.fail(new MutationError(problem));

	// Validate before writing. Moves keep indexes and Copy appends independent
	// records, preserving the source indexes and storage identities.
	const { anchor } = action;
	// Copy registers each new jukebox with this location. Move preserves the
	// count, and all jukeboxes continue to share the farm's selected track.
	let copiedJukeboxes = 0;
	const existingJukeboxes =
		copying && farm.miniJukeboxCount === undefined
			? (farm.objects ?? []).filter(({ value }) => isFarmJukebox(value)).length
			: 0;
	for (const member of members) {
		const target = {
			x: member.x + action.destination.x - anchor.x,
			y: member.y + action.destination.y - anchor.y,
		};
		if (member.kind === "building") {
			const building = farm.buildings?.[member.index];
			if (building && building.$type !== "$unknown") {
				const value = copying ? structuredClone(building) : building;
				value.tileX = target.x;
				value.tileY = target.y;
				if (copying && value.indoors?.$type === "StardewValley.AnimalHouse") {
					// New identities keep both entrances and Storage independent.
					const id = globalThis.crypto.randomUUID();
					value.id = id;
					value.indoors.uniqueName = `${value.indoors.name ?? value.buildingType ?? "Coop"}${id}`;
					value.currentOccupants = 0;
					value.indoors.animals = [];
					if (value.indoors.Animals != null) value.indoors.Animals = [];
					value.indoors.animalsThatLiveHere = [];
					farm.buildings?.push(value);
				}
			}
		} else if (member.kind === "object") {
			const entry = farm.objects?.[member.index];
			if (entry) {
				const value = copying ? structuredClone(entry) : entry;
				moveObjectGeometry(value, target);
				if (copying) {
					farm.objects?.push(value);
					if (isFarmJukebox(value.value)) copiedJukeboxes++;
				}
			}
		} else if (member.kind === "clump") {
			const source = farm.resourceClumps?.[member.index];
			if (source && source.$type !== "$unknown") {
				const value = copying ? structuredClone(source) : source;
				value.tile = { ...value.tile, X: target.x, Y: target.y };
				if (copying) farm.resourceClumps?.push(value);
			}
		} else if (member.kind === "large-terrain") {
			const source = farm.largeTerrainFeatures?.[member.index];
			if (source && source.$type !== "$unknown") {
				const value = copying ? structuredClone(source) : source;
				value.tilePosition = {
					...value.tilePosition,
					X: target.x,
					Y: target.y,
				};
				if (copying) farm.largeTerrainFeatures?.push(value);
			}
		} else if (
			member.kind === "flooring" ||
			member.kind === "soil" ||
			member.kind === "tree" ||
			member.kind === "terrain"
		) {
			const entry = farm.terrainFeatures?.[member.index];
			if (entry) {
				const value = copying ? structuredClone(entry) : entry;
				value.key = { ...value.key, X: target.x, Y: target.y };
				// The dictionary owns the position. Keep any saved soil
				// coordinate mirror aligned without adding an optional field.
				if (
					value.value.$type === "StardewValley.TerrainFeatures.HoeDirt" &&
					value.value.Tile != null
				)
					value.value.Tile = { ...value.value.Tile, X: target.x, Y: target.y };
				if (
					value.value.$type === "StardewValley.TerrainFeatures.Bush" &&
					value.value.tilePosition != null
				)
					value.value.tilePosition = {
						...value.value.tilePosition,
						X: target.x,
						Y: target.y,
					};
				if (
					(value.value.$type ===
						"StardewValley.TerrainFeatures.ResourceClump" ||
						value.value.$type === "StardewValley.TerrainFeatures.GiantCrop") &&
					value.value.tile != null
				)
					value.value.tile = { ...value.value.tile, X: target.x, Y: target.y };
				if (copying) farm.terrainFeatures?.push(value);
			}
		} else {
			const source = farm.furniture?.[member.index];
			const item = copying ? structuredClone(source) : source;
			const box =
				item && item.$type !== "$unknown" ? item.boundingBox : undefined;
			if (
				item &&
				item.$type !== "$unknown" &&
				box?.X !== undefined &&
				box.Y !== undefined
			) {
				const dx = target.x - member.x;
				const dy = target.y - member.y;
				// Translate the saved pixel rectangle without changing its rotation,
				// dimensions or the item's offset within its anchor tile.
				const x = box.X + dx * 64;
				const y = box.Y + dy * 64;
				item.boundingBox = {
					...box,
					X: x,
					Y: y,
					Location: { ...box.Location, X: x, Y: y },
				};
				item.tileLocation = {
					...item.tileLocation,
					X: (item.tileLocation?.X ?? member.x) + dx,
					Y: (item.tileLocation?.Y ?? member.y) + dy,
				};
				if (copying) farm.furniture?.push(item);
			}
		}
	}
	if (copiedJukeboxes > 0)
		farm.miniJukeboxCount =
			(farm.miniJukeboxCount ?? existingJukeboxes) + copiedJukeboxes;
	// Storage paths stay stable when copies append. Allocate fresh slot
	// handles for each new local inventory as part of the same history entry.
	if (copying && inventory) {
		const identities = { ...inventory.identities };
		let nextIdentity = inventory.nextIdentity;
		const allocateIdentity = () => `item:${++nextIdentity}`;
		for (const owner of inventoryContainers(document)) {
			if (owner.kind === "chest" && !Object.hasOwn(identities, owner.id))
				identities[owner.id] = owner.slots.map(allocateIdentity);
		}
		inventory = { ...inventory, identities, nextIdentity };
	}
	return Result.succeed({
		label: `${copying ? "Copy" : "Move"} ${members.length} farm ${members.length === 1 ? "record" : "records"}`,
		review: "standalone" as const,
		inventory,
	});
}
