import { Result } from "effect";

import catalog from "$generated/buildings.json";

import { placeIndoorItems } from "../animal-buildings.ts";
import type { SaveDocument } from "../domain.ts";
import { MutationError } from "../mutation-error.ts";
import type { MapTile } from "./interaction.ts";
import type { LocationMap } from "./map.ts";
import {
	farmMapAllowsPlacement,
	type FarmOccupancy,
	farmOccupancyProblem,
	readFarmOccupancy,
} from "./placement.ts";

type Farm = Parameters<typeof readFarmOccupancy>[0];
type Building = NonNullable<NonNullable<Farm["buildings"]>[number]>;

export interface FarmBuildingMarker extends MapTile {
	readonly index: number;
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly doors?: readonly MapTile[] | undefined;
	readonly moveReason?: string | undefined;
	readonly allowsFlooring?: boolean;
}

// Both the saved footprint check and transfer registration recognize these tiers.
export const vanillaCoopTiers = ["Coop", "Big Coop", "Deluxe Coop"];
const coopTiers = new Set(vanillaCoopTiers);

/** Read the saved footprint and expose move support only for vanilla coops. */
export function describeFarmBuilding(
	building: Building | null,
	index: number,
): FarmBuildingMarker | undefined {
	if (!building || building.$type === "$unknown") return undefined;
	const { tileX: x, tileY: y, tilesWide: width, tilesHigh: height } = building;
	if (
		x === undefined ||
		y === undefined ||
		width === undefined ||
		height === undefined ||
		![x, y, width, height].every(Number.isInteger) ||
		width < 1 ||
		height < 1
	)
		return undefined;

	// Vanilla saves use the base Building for current coops and can retain
	// the older Coop subtype. These tiers share the footprint, doors and instanced
	// AnimalHouse contract. Other buildings can still be selected and inspected.
	let moveReason: string | undefined;
	if (
		(building.$type !== "StardewValley.Buildings.Building" &&
			building.$type !== "StardewValley.Buildings.Coop") ||
		building.buildingType === undefined ||
		!coopTiers.has(building.buildingType)
	)
		moveReason = "Building moves currently support vanilla coops.";
	else if (
		(building.daysOfConstructionLeft ?? 0) !== 0 ||
		(building.daysUntilUpgrade ?? 0) !== 0
	)
		moveReason = "Finish construction or upgrading before moving this coop.";
	else if (
		building.indoors?.$type !== "StardewValley.AnimalHouse" ||
		(building.indoors.uniqueName?.trim() ?? "") === ""
	)
		moveReason = "This coop’s interior could not be verified.";
	else if (
		width !== 6 ||
		height !== 3 ||
		building.humanDoor?.X !== 1 ||
		building.humanDoor.Y !== 2 ||
		building.animalDoor?.X !== 2 ||
		building.animalDoor.Y !== 2
	)
		moveReason = "This coop has an unsupported footprint or door layout.";
	else if ((building.modData?.length ?? 0) !== 0)
		moveReason = "This coop has mod data that the move cannot verify.";

	const doors =
		moveReason === undefined
			? [
					{ x: 1, y: 3 },
					{ x: 2, y: 3 },
				]
			: undefined;
	return {
		index,
		name: building.buildingType ?? "Building",
		x,
		y,
		width,
		height,
		doors,
		moveReason,
	};
}

/** Enumerate the footprint and the approach tiles directly below both doors. */
export function buildingDestinationTiles(
	building: FarmBuildingMarker,
	anchor: MapTile,
) {
	const tiles: (MapTile & { door: boolean })[] = [];
	for (let y = 0; y < building.height; y++)
		for (let x = 0; x < building.width; x++)
			tiles.push({ x: anchor.x + x, y: anchor.y + y, door: false });
	for (const door of building.doors ?? [])
		tiles.push({ x: anchor.x + door.x, y: anchor.y + door.y, door: true });
	return tiles;
}

export interface MoveFarmCoop {
	readonly type: "farm-coop-move";
	readonly locationIndex: number;
	readonly buildingIndex: number;
	readonly source: MapTile;
	readonly destination: MapTile;
}

export function applyFarmCoopMove(
	document: SaveDocument,
	action: MoveFarmCoop,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm")
		return Result.fail(
			new MutationError("The selected farm is no longer available."),
		);
	const building = farm.buildings?.[action.buildingIndex];
	const marker = building
		? describeFarmBuilding(building, action.buildingIndex)
		: undefined;
	if (
		!building ||
		building.$type === "$unknown" ||
		!marker?.doors ||
		marker.x !== action.source.x ||
		marker.y !== action.source.y
	)
		return Result.fail(
			new MutationError("The selected coop is no longer available to move."),
		);
	// Repeat the saved occupancy checks at the queued revision. The viewport
	// separately checks the exported map's buildable and passable terrain.
	const occupancy = readFarmOccupancy(farm, action.buildingIndex);
	for (const tile of buildingDestinationTiles(marker, action.destination)) {
		if (
			![tile.x, tile.y].every(
				(value) => Number.isInteger(value) && value >= 0 && value < 110,
			)
		)
			return Result.fail(
				new MutationError("The coop and both doors must fit on the farm."),
			);
		const problem = farmOccupancyProblem(occupancy, tile, undefined, tile.door);
		if (problem !== undefined) return Result.fail(new MutationError(problem));
	}
	// The game reconstructs interior warps and animal home references from the
	// placed building and the same interior on load. Preserve that interior
	// and its resident IDs, storage paths, and contents by moving only the anchor.
	building.tileX = action.destination.x;
	building.tileY = action.destination.y;
	return Result.succeed({
		label: `Move ${marker.name}`,
		review: "standalone" as const,
	});
}

// These vanilla structures have a verified rectangular footprint and no
// additional map tiles outside it, apart from their configured door approaches.
// Map-bound buildings and buildings with additional dependencies need their
// own policy. Building and resident follow-up is tracked in #288.
const ordinaryBuildings = new Set([
	"Barn",
	"Big Barn",
	"Deluxe Barn",
	"Shed",
	"Big Shed",
	"Silo",
	"Well",
	"Mill",
	"Stable",
	"Fish Pond",
	"Slime Hutch",
	"Junimo Hut",
	"Earth Obelisk",
	"Water Obelisk",
	"Desert Obelisk",
	"Island Obelisk",
	"Gold Clock",
]);
const buildingCatalog = new Map<string, (typeof catalog)[number]>(
	catalog.map((row) => [row.name, row]),
);

export function describeGroupMoveBuilding(
	building: Building | null,
	index: number,
) {
	const marker = describeFarmBuilding(building, index);
	if (!marker || !building || building.$type === "$unknown") return marker;
	if (coopTiers.has(marker.name)) return { ...marker, allowsFlooring: true };
	const data = buildingCatalog.get(marker.name);
	if (!ordinaryBuildings.has(marker.name) || !data)
		return {
			...marker,
			moveReason: "This building’s map requirements are not supported by Move.",
		};
	if (
		(building.daysOfConstructionLeft ?? 0) !== 0 ||
		(building.daysUntilUpgrade ?? 0) !== 0
	)
		return {
			...marker,
			moveReason:
				"Finish construction or upgrading before moving this building.",
		};
	if (
		(building.modData?.length ?? 0) > 0 ||
		data.footprint?.X !== marker.width ||
		data.footprint.Y !== marker.height
	)
		return {
			...marker,
			moveReason: "This building has custom placement data.",
		};
	// Confirm saved door positions against the vanilla layout. Animal doors on
	// barns span two tiles, so reserve both approach tiles for the group.
	const doors: MapTile[] = [];
	const human = data.humanDoor;
	const animal = data.animalDoor;
	if (
		(human &&
			(human.X !== building.humanDoor?.X ||
				human.Y !== building.humanDoor.Y)) ||
		(animal &&
			(animal.X !== building.animalDoor?.X ||
				animal.Y !== building.animalDoor.Y))
	)
		return {
			...marker,
			moveReason: "This building’s saved doors do not match its layout.",
		};
	if (human) doors.push({ x: human.X, y: marker.height });
	if (animal)
		doors.push(
			{ x: animal.X, y: marker.height },
			{ x: animal.X + 1, y: marker.height },
		);
	return {
		...marker,
		doors,
		moveReason: undefined,
		allowsFlooring: marker.name !== "Well",
	};
}

// Starter buildings have a verified vanilla footprint and either no interior
// or an interior we can initialize from the existing upgrade catalog.
export const farmBuildingChoices = [
	"Coop",
	"Barn",
	"Shed",
	"Silo",
	"Well",
] as const;
type FarmBuildingChoice = (typeof farmBuildingChoices)[number];

function buildingPlacementChoice(name: string) {
	if (!farmBuildingChoices.some((choice) => choice === name)) return undefined;
	const data = buildingCatalog.get(name);
	if (!data?.footprint) return undefined;
	const animalHouse = name === "Coop" || name === "Barn";
	const doors: MapTile[] = [];
	// Approaches are immediately outside the footprint. The Barn has a
	// double-width animal door, so both of its approach tiles stay clear.
	if (data.humanDoor)
		doors.push({ x: data.humanDoor.X, y: data.humanDoor.Y + 1 });
	if (data.animalDoor) {
		doors.push({ x: data.animalDoor.X, y: data.animalDoor.Y + 1 });
		if (name === "Barn")
			doors.push({ x: data.animalDoor.X + 1, y: data.animalDoor.Y + 1 });
	}
	return {
		data,
		animalHouse,
		marker: {
			index: -1,
			name,
			x: 0,
			y: 0,
			width: data.footprint.X,
			height: data.footprint.Y,
			doors,
			allowsFlooring: name !== "Well",
		},
	};
}

export function previewFarmBuilding(
	map: Pick<LocationMap, "width" | "height" | "buildable" | "placement">,
	occupancy: FarmOccupancy,
	anchor: MapTile,
	name: FarmBuildingChoice,
) {
	const choice = buildingPlacementChoice(name);
	if (!choice) return undefined;
	const tiles = buildingDestinationTiles(choice.marker, anchor);
	for (const tile of tiles) {
		if (
			tile.x < 0 ||
			tile.y < 0 ||
			tile.x >= map.width ||
			tile.y >= map.height ||
			!farmMapAllowsPlacement(
				map,
				tile,
				tile.door ? map.placement : map.buildable,
			)
		)
			return {
				anchor,
				tiles,
				problem: tile.door
					? "The map blocks an entrance approach."
					: "The map blocks this footprint.",
			};
		const problem = farmOccupancyProblem(
			occupancy,
			tile,
			undefined,
			tile.door || choice.marker.allowsFlooring,
		);
		if (problem !== undefined) return { anchor, tiles, problem };
	}
	return { anchor, tiles, problem: undefined };
}

export interface PlaceFarmBuilding {
	readonly type: "farm-building-place";
	readonly locationIndex: number;
	readonly buildingType: string;
	readonly anchor: MapTile;
}

export function applyFarmBuildingPlacement(
	document: SaveDocument,
	action: PlaceFarmBuilding,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	const choice = buildingPlacementChoice(action.buildingType);
	if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm" || !choice)
		return Result.fail(new MutationError("No eligible building placement."));

	// Recheck saved collisions at the queued revision. Static map restrictions
	// are checked by the preview that supplies the command's anchor.
	const { marker, data, animalHouse } = choice;
	const occupancy = readFarmOccupancy(farm);
	for (const tile of buildingDestinationTiles(marker, action.anchor)) {
		if (
			![tile.x, tile.y].every(
				(value) => Number.isInteger(value) && value >= 0 && value < 110,
			)
		)
			return Result.fail(
				new MutationError(
					"The building and its entrances must fit on the farm.",
				),
			);
		const problem = farmOccupancyProblem(
			occupancy,
			tile,
			undefined,
			tile.door || marker.allowsFlooring,
		);
		if (problem !== undefined) return Result.fail(new MutationError(problem));
	}

	const id = globalThis.crypto.randomUUID();
	const interiorBase = {
		name: data.name,
		uniqueName: `${data.name}${id}`,
		isFarm: true,
		isStructure: true,
		isOutdoors: false,
		objects: [],
	};
	const indoors = animalHouse
		? {
				$type: "StardewValley.AnimalHouse" as const,
				...interiorBase,
				animalLimit: data.maxOccupants,
				animals: [],
				animalsThatLiveHere: [],
			}
		: data.name === "Shed"
			? { $type: "StardewValley.Shed" as const, ...interiorBase }
			: undefined;
	// Empty animal buildings still need the game's built-in feed hopper.
	if (indoors && placeIndoorItems(indoors, data.indoorItems).length > 0)
		return Result.fail(
			new MutationError(
				"The building’s default interior could not be initialized.",
			),
		);

	(farm.buildings ??= []).push({
		$type: "StardewValley.Buildings.Building",
		id,
		buildingType: data.name,
		tileX: action.anchor.x,
		tileY: action.anchor.y,
		tilesWide: marker.width,
		tilesHigh: marker.height,
		humanDoor: data.humanDoor ?? { X: -1, Y: -1 },
		animalDoor: data.animalDoor ?? { X: -1, Y: -1 },
		hayCapacity: data.hayCapacity,
		...(data.maxOccupants === undefined
			? {}
			: { maxOccupants: data.maxOccupants }),
		owner: document.SaveGame.player.UniqueMultiplayerID,
		currentOccupants: 0,
		daysOfConstructionLeft: 0,
		daysUntilUpgrade: 0,
		fadeWhenPlayerIsBehind: true,
		...(indoors ? { indoors } : {}),
	});
	return Result.succeed({
		label: `Place ${data.name}`,
		review: "standalone" as const,
	});
}
