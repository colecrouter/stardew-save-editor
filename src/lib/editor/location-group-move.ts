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
	farmFurnitureBounds,
	farmMapAllowsPlacement,
	type FarmOccupancy,
	farmOccupancyProblem,
	isMovableChest,
	moveObjectGeometry,
	readFarmOccupancy,
	type SavedObject,
} from "./location-placement.ts";
import type { TileArea } from "./location-removal.ts";
import { readSoilState } from "./location-soil.ts";
import type { TerrainMarker } from "./location-terrain.ts";
import { MutationError } from "./mutation-error.ts";
import { record } from "./plain-data.ts";

export interface FarmMoveMember extends MapTile {
	readonly kind: "object" | "building" | "flooring" | "soil" | "furniture";
	readonly index: number;
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly doors?: readonly MapTile[] | undefined;
	readonly moveReason?: string | undefined;
	readonly allowsFlooring?: boolean;
	readonly bareSoil?: boolean;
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
	return isMovableChest(value);
}

type Farm = Parameters<typeof readFarmOccupancy>[0];

// Vanilla stand-alone production machines whose processing state is saved with
// the object. Exclude location-dependent machines and animal incubators.
const copyableMachines = new Set([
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
	"211",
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
	for (const [index, { key, value }] of (farm.objects ?? []).entries()) {
		if (key.X === undefined || key.Y === undefined) continue;
		const name =
			value.$type === "$unknown" ? "Unknown object" : (value.name ?? "Object");
		members.push({
			kind: "object",
			index,
			name,
			x: key.X,
			y: key.Y,
			width: 1,
			height: 1,
			copyable:
				hasIndependentCopyState(value) &&
				isMovableFarmObject(value) &&
				(value.$type === "StardewValley.Fence" ||
					isMovableChest(value) ||
					(value.$type === "StardewValley.Object" &&
						value.bigCraftable === true &&
						value.itemId !== undefined &&
						copyableMachines.has(value.itemId))),
			moveReason: isMovableFarmObject(value)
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
	for (const [index, item] of (farm.furniture ?? []).entries()) {
		if (!item || item.$type === "$unknown") continue;
		const bounds = farmFurnitureBounds(item);
		if (bounds)
			members.push({
				...bounds,
				kind: "furniture",
				index,
				name: item.name ?? "Furniture",
				// Storage furniture and décor holding another record need copy rules of their own.
				copyable:
					item.$type === "StardewValley.Objects.Furniture" &&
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
	const counts = { object: 0, building: 0, flooring: 0, soil: 0, furniture: 0 };
	for (const member of selected) counts[member.kind] += 1;
	const staying = new Map<string, number>();
	for (const marker of terrain) {
		// Flooring and soil already have group members with eligibility checks.
		if (marker.kind !== "flooring" && marker.kind !== "soil" && touches(marker))
			staying.set(marker.label, (staying.get(marker.label) ?? 0) + 1);
	}

	function operationSummary(operation: FarmGroupOperation) {
		// An unsupported member blocks the entire operation. List each distinct
		// reason once so a large selection does not repeat the same explanation.
		const problems = new Set<string>();
		if (occupancyIncomplete)
			problems.add("Some saved records have unknown footprints.");
		for (const member of selected) {
			const problem = farmGroupSourceProblem([member], operation);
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
	for (const member of members) {
		if (operation === "copy" && member.copyable !== true)
			return `${member.name} is not supported by Copy.`;
		if (member.moveReason !== undefined)
			return `${member.name}: ${member.moveReason}`;
	}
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
		"width" | "height" | "placement" | "buildable" | "diggable"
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
			({ objectIndex, buildingIndex, terrainIndex, furnitureIndex }) =>
				!ids.has(`object:${objectIndex}`) &&
				!ids.has(`building:${buildingIndex}`) &&
				!ids.has(`flooring:${terrainIndex}`) &&
				!ids.has(`soil:${terrainIndex}`) &&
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
			solid: "object" | "bare-soil" | "other" | null;
			door: boolean;
			floor: boolean;
			blocksFloor: boolean;
		}
	>();
	// Destination decorations use tile coordinates rather than member IDs.
	// If two records land on a blocked tile, both get the same red overlay.
	let firstProblem: string | undefined;
	function markBlocked(key: string, reason: string) {
		blockedTiles.add(key);
		firstProblem ??= reason;
	}

	for (const cell of farmMoveCells(members, anchor, destination)) {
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
		// Cultivated soil needs the same ground the Till tool can use.
		const placementMask = soil
			? map?.diggable
			: buildingTile
				? map?.buildable
				: map?.placement;
		if (map && !farmMapAllowsPlacement(map, cell, placementMask))
			markBlocked(key, `${label} at (${x}, ${y}) is blocked by the farm map.`);
		const floor = member.kind === "flooring";
		const problem = farmOccupancyProblem(
			floor ? floorOccupancy : remaining,
			cell,
			undefined,
			!floor && !soil && (!buildingTile || member.allowsFlooring === true),
		);
		if (problem !== undefined) markBlocked(key, `${label}: ${problem}`);

		// Open door approaches may share paths or another approach. Buildings
		// and flooring still use the same collision rule as separate moves.
		const prior = claimed.get(key) ?? {
			solid: null,
			door: false,
			floor: false,
			blocksFloor: false,
		};
		const blocksFloor =
			soil || (buildingTile && member.allowsFlooring !== true);
		const solid =
			floor || door
				? null
				: member.kind === "object"
					? "object"
					: member.bareSoil === true
						? "bare-soil"
						: "other";
		// Preserve an object already placed on bare tilled soil when both
		// records travel together. Neither may overlap a third solid record.
		const sharesBareSoil =
			(solid === "object" && prior.solid === "bare-soil") ||
			(solid === "bare-soil" && prior.solid === "object");
		if (
			floor
				? prior.floor || prior.blocksFloor
				: (prior.solid !== null && !sharesBareSoil) ||
					(!door && prior.door) ||
					(blocksFloor && prior.floor)
		)
			markBlocked(key, `${label} overlaps the moving group at (${x}, ${y}).`);
		claimed.set(key, {
			solid: sharesBareSoil ? "other" : (solid ?? prior.solid),
			floor: prior.floor || floor,
			door: prior.door || door,
			blocksFloor: prior.blocksFloor || blocksFloor,
		});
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
				if (copying) farm.objects?.push(value);
			}
		} else if (member.kind === "flooring" || member.kind === "soil") {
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
