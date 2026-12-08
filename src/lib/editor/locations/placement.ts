import buildingCatalog from "$generated/buildings.json";

import type { SaveDocument } from "../session/domain.ts";
import { nonemptyText } from "../session/plain-data.ts";
import { hasSeparateWalletItems } from "../storage/storage-policy.ts";
import type { MapTile } from "./interaction.ts";
import { farmMapContains, type FarmMapRules } from "./map-rules.ts";
import type { LocationMap } from "./map.ts";
import { fruitSaplingClearance } from "./tree-spacing.ts";

type Farm = Extract<
	NonNullable<NonNullable<SaveDocument["SaveGame"]["locations"]>[number]>,
	{ $type: "StardewValley.Farm" }
>;

export type SavedObject = NonNullable<Farm["objects"]>[number]["value"];
type Chest = Extract<SavedObject, { $type: "StardewValley.Objects.Chest" }>;

/** Move supports vanilla player chests with local storage, including large variants. */
export function isMovableChest(value: SavedObject): value is Chest {
	return (
		value.$type === "StardewValley.Objects.Chest" &&
		value.playerChest === true &&
		value.fridge !== true &&
		value.giftbox !== true &&
		// Stone chests share ordinary storage. Large chests use BigChest
		// metadata for capacity, while linked and automated variants stay put.
		(value.itemId === "130" || value.itemId === "232"
			? value.specialChestType === undefined ||
				value.specialChestType === "None"
			: (value.itemId === "BigChest" || value.itemId === "BigStoneChest") &&
				value.specialChestType === "BigChest") &&
		(value.globalInventoryId == null || value.globalInventoryId === "") &&
		(value.modData?.length ?? 0) === 0
	);
}

/** Match the key used by the game's chest inventory lookup. */
export function sharedChestKey(value: SavedObject) {
	if (value.$type !== "StardewValley.Objects.Chest") return undefined;
	return (
		nonemptyText(value.globalInventoryId) ??
		(value.specialChestType === "JunimoChest" ? "JunimoChests" : undefined)
	);
}

/** Recognize player chest endpoints without assuming ownership of team items. */
export function isSharedFarmChest(value: SavedObject) {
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
	// Shipping and automation variants have additional placement rules.
	return (
		nonemptyText(value.globalInventoryId) !== undefined &&
		(special === undefined || special === "None" || special === "BigChest")
	);
}

/** Deleting or duplicating a shared endpoint is safe only for its team reference.
 * Moving the original can preserve endpoint-owned state without duplicating it. */
export function sharedChestEndpointProblem(value: SavedObject) {
	if (value.$type !== "StardewValley.Objects.Chest")
		return "Unknown shared chest data.";
	if (hasSeparateWalletItems(value)) return "Contains separate-wallet items.";
	if (value.heldObject != null || value.lastInputItem != null)
		return "Contains unsupported state.";
	return undefined;
}

/** Vanilla bush collision width. Unknown sizes keep a conservative footprint. */
export function bushWidth(size: number | undefined) {
	return size === 2
		? 3
		: size === 1 || size === 4
			? 2
			: size === 0 || size === 3
				? 1
				: 4;
}

/** Rectangles in saved tiles. Missing bounds prevent placement for this farm. */
export interface FarmOccupancy {
	readonly blocked: readonly {
		x: number;
		y: number;
		width: number;
		height: number;
		label: string;
		flooring?: boolean;
		buildingIndex?: number;
		doorApproach?: true;
		objectIndex?: number;
		terrainIndex?: number;
		youngFruit?: true;
		terrainKind?: "bare-soil" | "fruit-tree" | "wild-tree" | "mature-wild-tree";
		clumpIndex?: number;
		largeTerrainIndex?: number;
		furnitureIndex?: number;
	}[];
	readonly incomplete: boolean;
}

/** Older fruit tree records may only record the growth stage. */
export function isYoungFruitTree(tree: {
	daysUntilMature?: number;
	growthStage?: number;
}) {
	return (tree.daysUntilMature ?? (tree.growthStage === 4 ? 0 : 1)) > 0;
}

/** Read exterior approach tiles from valid saved door offsets. */
export function buildingDoorApproaches(
	name: string,
	width: number,
	height: number,
	humanDoor?: { X?: number; Y?: number } | null,
	animalDoor?: { X?: number; Y?: number } | null,
): MapTile[] {
	const doors: MapTile[] = [];
	const barn = name === "Barn" || name === "Big Barn" || name === "Deluxe Barn";
	// Negative coordinates denote an absent door. A door inside the
	// footprint already has its next tile covered by the building itself.
	for (const [door, span] of [
		[humanDoor, 1],
		[animalDoor, barn ? 2 : 1],
	] as const) {
		const x = door?.X;
		if (
			x === undefined ||
			!Number.isInteger(x) ||
			x < 0 ||
			x >= width ||
			door?.Y !== height - 1
		)
			continue;
		// Barn animal doors span two tiles. Clip malformed door offsets to
		// the saved width without reserving a tile beside the building.
		for (let column = x; column < Math.min(x + span, width); column++)
			doors.push({ x: column, y: height });
	}
	return doors;
}

const buildingsByName = new Map<string, (typeof buildingCatalog)[number]>(
	buildingCatalog.map((row) => [row.name, row]),
);

export function farmBuildingData(name: string) {
	return buildingsByName.get(name);
}

/** Extra exterior areas use relative tile coordinates, like door approaches. */
export function buildingExteriorAreas(name: string, doors: readonly MapTile[]) {
	const data = farmBuildingData(name);
	const additional =
		data && "additionalPlacementTiles" in data
			? (data.additionalPlacementTiles ?? [])
			: [];
	return [
		...doors.map(({ x, y }) => ({ x, y, width: 1, height: 1, passable: true })),
		...additional.map(({ area, passable }) => ({
			x: area.X,
			y: area.Y,
			width: area.Width,
			height: area.Height,
			passable,
		})),
	];
}

export function readFarmOccupancy(farm: Farm): FarmOccupancy {
	const blocked: FarmOccupancy["blocked"][number][] = [];
	let incomplete = false;

	// Reserve saved footprints even where the base map shows bare ground.
	function reserve(
		label: string,
		x?: number,
		y?: number,
		width = 1,
		height = 1,
		buildingIndex?: number,
		flooring = false,
		objectIndex?: number,
		terrainIndex?: number,
		furnitureIndex?: number,
		terrainKind?: "bare-soil" | "fruit-tree" | "wild-tree" | "mature-wild-tree",
		source?:
			| { clumpIndex: number }
			| { largeTerrainIndex: number }
			| { youngFruit: true },
	) {
		if (
			x === undefined ||
			y === undefined ||
			![x, y, width, height].every(Number.isInteger) ||
			width <= 0 ||
			height <= 0
		) {
			incomplete = true;
			return;
		}
		blocked.push({
			x,
			y,
			width,
			height,
			label,
			...(flooring ? { flooring } : {}),
			...(objectIndex === undefined ? {} : { objectIndex }),
			...(terrainIndex === undefined ? {} : { terrainIndex }),
			...(terrainKind === undefined ? {} : { terrainKind }),
			...(furnitureIndex === undefined ? {} : { furnitureIndex }),
			...(buildingIndex === undefined ? {} : { buildingIndex }),
			...source,
		});
	}

	for (const [index, { key, value }] of (farm.objects ?? []).entries())
		reserve(
			value.$type === "$unknown"
				? "an unknown object"
				: (nonemptyText(value.name) ?? "a placed object"),
			key.X,
			key.Y,
			1,
			1,
			undefined,
			false,
			index,
		);
	for (const [index, { key, value }] of (
		farm.terrainFeatures ?? []
	).entries()) {
		// Keep flooring beneath the footprint intact. The two door approaches
		// may use saved flooring as a walkable path.
		const flooring = value.$type === "StardewValley.TerrainFeatures.Flooring";
		const label = flooring
			? "flooring"
			: value.$type === "StardewValley.TerrainFeatures.Tree"
				? "a tree"
				: value.$type === "StardewValley.TerrainFeatures.Grass"
					? "grass"
					: "a terrain feature";
		// Bare soil does not obstruct fruit-tree growth. Fruit trees also need
		// extra separation from other fruit trees when establishing a sapling.
		const kind =
			value.$type === "StardewValley.TerrainFeatures.FruitTree"
				? "fruit-tree"
				: value.$type === "StardewValley.TerrainFeatures.Tree"
					? (value.growthStage ?? 0) >= 5
						? "mature-wild-tree"
						: "wild-tree"
					: value.$type === "StardewValley.TerrainFeatures.HoeDirt" &&
						  value.crop == null
						? "bare-soil"
						: undefined;
		// Some saves store bushes and clumps in the tile dictionary. Use
		// their full footprint there just as in the dedicated collections.
		const clump =
			value.$type === "StardewValley.TerrainFeatures.ResourceClump" ||
			value.$type === "StardewValley.TerrainFeatures.GiantCrop";
		if (clump && (value.width === undefined || value.height === undefined)) {
			incomplete = true;
			continue;
		}
		const width = clump
			? value.width
			: value.$type === "StardewValley.TerrainFeatures.Bush"
				? bushWidth(value.size)
				: 1;
		reserve(
			label,
			key.X,
			key.Y,
			width,
			clump ? value.height : 1,
			undefined,
			flooring,
			undefined,
			index,
			undefined,
			kind,
			value.$type === "StardewValley.TerrainFeatures.FruitTree" &&
				isYoungFruitTree(value)
				? { youngFruit: true }
				: undefined,
		);
	}
	for (const [index, building] of (farm.buildings ?? []).entries()) {
		// Tag the footprint and its approaches with the same owner so
		// transfer validation can vacate both together.
		if (building === null) continue;
		if (
			building.$type === "$unknown" ||
			building.tilesWide === undefined ||
			building.tilesHigh === undefined
		) {
			incomplete = true;
			continue;
		}
		const { tileX, tileY, tilesWide, tilesHigh } = building;
		const label = nonemptyText(building.buildingType) ?? "a building";
		reserve(label, tileX, tileY, tilesWide, tilesHigh, index);
		if (tileX === undefined || tileY === undefined) continue;
		const doors = buildingDoorApproaches(
			label,
			tilesWide,
			tilesHigh,
			building.humanDoor,
			building.animalDoor,
		);
		// Reserve external fixtures such as the mailbox as solid. Walkable
		// approaches block new obstacles but can still share flooring.
		for (const area of buildingExteriorAreas(label, doors)) {
			blocked.push({
				x: tileX + area.x,
				y: tileY + area.y,
				width: area.width,
				height: area.height,
				label: area.passable
					? `${label} entrance approach`
					: `${label} exterior fixture`,
				buildingIndex: index,
				...(area.passable ? { doorApproach: true } : {}),
			});
		}
	}
	for (const [index, clump] of (farm.resourceClumps ?? []).entries()) {
		if (clump === null) continue;
		if (
			clump.$type === "$unknown" ||
			clump.width === undefined ||
			clump.height === undefined
		)
			incomplete = true;
		else
			reserve(
				"a large obstacle",
				clump.tile?.X,
				clump.tile?.Y,
				clump.width,
				clump.height,
				undefined,
				false,
				undefined,
				undefined,
				undefined,
				undefined,
				{ clumpIndex: index },
			);
	}
	for (const [index, bush] of (farm.largeTerrainFeatures ?? []).entries()) {
		if (bush === null) continue;
		if (bush.$type === "$unknown") incomplete = true;
		else
			reserve(
				"a bush",
				bush.tilePosition?.X,
				bush.tilePosition?.Y,
				bushWidth(bush.size),
				1,
				undefined,
				false,
				undefined,
				undefined,
				undefined,
				undefined,
				{ largeTerrainIndex: index },
			);
	}
	for (const [index, furniture] of (farm.furniture ?? []).entries()) {
		if (furniture === null) continue;
		const bounds = farmFurnitureBounds(furniture);
		if (bounds === undefined) incomplete = true;
		else
			reserve(
				"furniture",
				bounds.x,
				bounds.y,
				bounds.width,
				bounds.height,
				undefined,
				false,
				undefined,
				undefined,
				index,
			);
	}
	return { blocked, incomplete };
}

/** Round the saved, rotation-adjusted game-pixel bounds out to touched tiles. */
export function farmFurnitureBounds(
	furniture: NonNullable<NonNullable<Farm["furniture"]>[number]>,
) {
	if (furniture.$type === "$unknown") return undefined;
	const box = furniture.boundingBox;
	if (
		box?.X === undefined ||
		box.Y === undefined ||
		box.Width === undefined ||
		box.Height === undefined ||
		box.Width <= 0 ||
		box.Height <= 0
	)
		return undefined;

	const x = Math.floor(box.X / 64);
	const y = Math.floor(box.Y / 64);
	return {
		x,
		y,
		width: Math.ceil((box.X + box.Width) / 64) - x,
		height: Math.ceil((box.Y + box.Height) / 64) - y,
	};
}

/** Test the exported map mask after the caller has checked tile bounds. */
export function farmMapAllowsPlacement(
	map: Pick<LocationMap, "width" | "placement">,
	tile: MapTile,
	mask = map.placement,
) {
	return mask.has(tile.y * map.width + tile.x);
}

/** Sprinklers need a known Back-layer mask in addition to normal placement. */
export function farmMapAllowsSprinkler(
	map: Pick<LocationMap, "width"> & Partial<Pick<LocationMap, "noSprinklers">>,
	tile: MapTile,
) {
	return map.noSprinklers?.has(tile.y * map.width + tile.x) === false;
}

/** Index only the playable grid. Malformed or oversized saved rectangles
 * still reserve their in-bounds intersection without unbounded expansion. */
export function indexFarmOccupancy(
	occupancy: FarmOccupancy,
	{ width, height }: Pick<LocationMap, "width" | "height">,
) {
	const cells = new Map<number, FarmOccupancy["blocked"][number][]>();
	for (const footprint of occupancy.blocked)
		for (
			let y = Math.max(0, footprint.y);
			y < Math.min(height, footprint.y + footprint.height);
			y++
		)
			for (
				let x = Math.max(0, footprint.x);
				x < Math.min(width, footprint.x + footprint.width);
				x++
			) {
				const key = y * width + x;
				const existing = cells.get(key);
				if (existing) existing.push(footprint);
				else cells.set(key, [footprint]);
			}

	const empty: FarmOccupancy["blocked"] = [];
	return (tile: MapTile): FarmOccupancy => ({
		incomplete: occupancy.incomplete,
		// Growth checks may reach just outside the map. Keep the original
		// query semantics there and avoid wrapping adjacent rows.
		blocked: farmMapContains({ width, height }, tile)
			? (cells.get(tile.y * width + tile.x) ?? empty)
			: occupancy.blocked,
	});
}

export type FarmOccupancyLookup = ReturnType<typeof indexFarmOccupancy>;

/** Expand a bounded rectangle in row order, without building-only claims. */
export function farmRectangleTiles(
	anchor: MapTile,
	{ width, height }: { width: number; height: number },
) {
	return Array.from({ length: width * height }, (_, index) => ({
		x: anchor.x + (index % width),
		y: anchor.y + Math.floor(index / width),
	}));
}

/**
 * Saved flooring and placed objects have separate slots. Callers with a
 * compatible footprint can allow the path underneath while still checking
 * other saved occupants. Unknown footprints block edits until accounted for.
 */
export function farmOccupancyProblem(
	occupancy: FarmOccupancy,
	tile: MapTile & { readonly door?: boolean },
	allowFlooring = false,
	exceptObject?: number,
) {
	if (occupancy.incomplete)
		return "Some saved objects have unknown footprints.";
	const blocker = occupancy.blocked.find(
		({ x, y, width, height, flooring, objectIndex, doorApproach }) =>
			(exceptObject === undefined || exceptObject !== objectIndex) &&
			(!allowFlooring || flooring !== true) &&
			// Two approaches can share a tile. Only a solid claim blocks access.
			(tile.door !== true || doorApproach !== true) &&
			tile.x >= x &&
			tile.y >= y &&
			tile.x < x + width &&
			tile.y < y + height,
	);
	return blocker
		? `Tile (${tile.x}, ${tile.y}) is occupied by ${blocker.label}.`
		: undefined;
}

/** Validate the same solid footprint for Preview and Apply. Door approaches
 * reserve access, but they neither need buildable soil nor block growth. */
export function farmFootprintProblem(
	map: Pick<FarmMapRules, "width" | "height" | "placement">,
	occupancy: FarmOccupancy,
	tiles: readonly (MapTile & { readonly door?: boolean })[],
	allowsFlooring: boolean,
	buildable?: FarmMapRules["buildable"],
) {
	const occupancyAt = indexFarmOccupancy(occupancy, map);
	const saplingProblem = fruitSaplingClearance(occupancy);
	for (const tile of tiles) {
		const door = tile.door === true;
		const mask = door ? map.placement : (buildable ?? map.placement);
		if (!farmMapContains(map, tile) || !farmMapAllowsPlacement(map, tile, mask))
			return door
				? "The map blocks an entrance approach."
				: "The map blocks this footprint.";
		const problem =
			farmOccupancyProblem(occupancyAt(tile), tile, door || allowsFlooring) ??
			(door ? undefined : saplingProblem(tile));
		if (problem !== undefined) return problem;
	}
	return undefined;
}

/** Keep the dictionary key, saved anchor and pixel bounds aligned after a move. */
export function moveObjectGeometry(
	entry: NonNullable<Farm["objects"]>[number],
	destination: MapTile,
) {
	const value = entry.value;
	if (value.$type === "$unknown") return;
	entry.key = { ...entry.key, X: destination.x, Y: destination.y };
	movePlacedObjectAnchor(value, destination);

	// Fence torches use the fence's world coordinates. Held machine contents
	// remain inventory records, so their internal fields stay as saved.
	if (
		value.$type === "StardewValley.Fence" &&
		value.heldObject?.$type === "StardewValley.Torch"
	)
		movePlacedObjectAnchor(value.heldObject, destination);
}

function movePlacedObjectAnchor(
	value: Exclude<SavedObject, { $type: "$unknown" }>,
	destination: MapTile,
) {
	value.tileLocation = {
		...value.tileLocation,
		X: destination.x,
		Y: destination.y,
	};
	const x = destination.x * 64;
	const y = destination.y * 64;
	// Stardew recalculates all mirrors of a placed object's 64-pixel box when
	// its tile changes. Preserve any unrelated extension fields in the record.
	value.boundingBox = {
		...value.boundingBox,
		X: x,
		Y: y,
		Width: 64,
		Height: 64,
		Location: { ...value.boundingBox?.Location, X: x, Y: y },
		Size: { ...value.boundingBox?.Size, X: 64, Y: 64 },
	};
}
