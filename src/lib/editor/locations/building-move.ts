import { Result } from "effect";

import { placeIndoorItems } from "../farm/animal-buildings.ts";
import { farmBuildingData } from "../farm/animalBuildingData.ts";
import type { IndoorItemConstruction } from "../inventory/item-construction.svelte.ts";
import type { SaveDocument } from "../session/domain.ts";
import type { MapTile } from "./interaction.ts";
import type { FarmMapRules } from "./map-rules.ts";
import type { LocationMap } from "./map.ts";
import {
	buildingDoorApproaches,
	buildingExteriorAreas,
	farmFootprintProblem,
	type FarmOccupancy,
	farmRectangleTiles,
	readFarmOccupancy,
} from "./placement.ts";
import { issue, locationError, type LocationProblem } from "./problems.ts";

type Farm = Parameters<typeof readFarmOccupancy>[0];
type Building = NonNullable<NonNullable<Farm["buildings"]>[number]>;

export interface FarmBuildingMarker extends MapTile {
	readonly index: number;
	readonly name: string;
	readonly nameMissing: boolean;
	readonly width: number;
	readonly height: number;
	readonly doors?: readonly MapTile[] | undefined;
	readonly moveReason?: LocationProblem | undefined;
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
	let moveReason: LocationProblem | undefined;
	if (
		(building.$type !== "StardewValley.Buildings.Building" &&
			building.$type !== "StardewValley.Buildings.Coop") ||
		building.buildingType === undefined ||
		!coopTiers.has(building.buildingType)
	)
		moveReason = issue("coopOnly");
	else if (
		(building.daysOfConstructionLeft ?? 0) !== 0 ||
		(building.daysUntilUpgrade ?? 0) !== 0
	)
		moveReason = issue("coopConstruction");
	else if (
		building.indoors?.$type !== "StardewValley.AnimalHouse" ||
		(building.indoors.uniqueName?.trim() ?? "") === ""
	)
		moveReason = issue("coopInterior");
	else if (
		width !== 6 ||
		height !== 3 ||
		building.humanDoor?.X !== 1 ||
		building.humanDoor.Y !== 2 ||
		building.animalDoor?.X !== 2 ||
		building.animalDoor.Y !== 2
	)
		moveReason = issue("coopLayout");
	else if ((building.modData?.length ?? 0) !== 0)
		moveReason = issue("coopMods");

	const doors =
		moveReason === undefined
			? buildingDoorApproaches(
					building.buildingType ?? "",
					width,
					height,
					building.humanDoor,
					building.animalDoor,
				)
			: undefined;
	return {
		index,
		// Keep an absent type distinct from a custom building named “Building”.
		name: building.buildingType ?? "Building",
		nameMissing: building.buildingType === undefined,
		allowsFlooring:
			farmBuildingData(building.buildingType ?? "")
				?.allowsFlooringUnderneath === true,
		x,
		y,
		width,
		height,
		doors,
		moveReason,
	};
}

/** Enumerate the footprint, approach tiles, and external fixtures. */
export function buildingDestinationTiles(
	building: Pick<FarmBuildingMarker, "width" | "height" | "name" | "doors">,
	anchor: MapTile,
) {
	const tiles = farmRectangleTiles(anchor, building).map((tile) => ({
		...tile,
		door: false,
	}));
	for (const area of buildingExteriorAreas(building.name, building.doors ?? []))
		for (const tile of farmRectangleTiles(
			{ x: anchor.x + area.x, y: anchor.y + area.y },
			area,
		))
			tiles.push({ ...tile, door: area.passable });
	return tiles;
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

export function describeGroupMoveBuilding(
	building: Building | null,
	index: number,
) {
	const marker = describeFarmBuilding(building, index);
	if (!marker || !building || building.$type === "$unknown") return marker;
	if (coopTiers.has(marker.name)) return marker;
	const data = farmBuildingData(marker.name);
	if (!ordinaryBuildings.has(marker.name) || !data)
		return {
			...marker,
			moveReason: issue("buildingRequirements"),
		};
	if (
		(building.daysOfConstructionLeft ?? 0) !== 0 ||
		(building.daysUntilUpgrade ?? 0) !== 0
	)
		return {
			...marker,
			moveReason: issue("buildingConstruction"),
		};
	if (
		(building.modData?.length ?? 0) > 0 ||
		data.footprint?.X !== marker.width ||
		data.footprint.Y !== marker.height
	)
		return {
			...marker,
			moveReason: issue("buildingPlacement"),
		};
	// Confirm saved door positions against the vanilla layout. Animal doors on
	// barns span two tiles, so reserve both approach tiles for the group.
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
			moveReason: issue("buildingDoors"),
		};
	const doors = buildingDoorApproaches(
		marker.name,
		marker.width,
		marker.height,
		human,
		animal,
	);
	return {
		...marker,
		doors,
		moveReason: undefined,
		allowsFlooring: data.allowsFlooringUnderneath,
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
	const data = farmBuildingData(name);
	if (!data?.footprint) return undefined;
	const animalHouse = name === "Coop" || name === "Barn";
	const doors = buildingDoorApproaches(
		name,
		data.footprint.X,
		data.footprint.Y,
		data.humanDoor,
		data.animalDoor,
	);
	return {
		data,
		animalHouse,
		marker: {
			index: -1,
			name,
			nameMissing: false,
			x: 0,
			y: 0,
			width: data.footprint.X,
			height: data.footprint.Y,
			doors,
			allowsFlooring: data.allowsFlooringUnderneath,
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
	return {
		anchor,
		tiles,
		problem: farmFootprintProblem(
			map,
			occupancy,
			tiles,
			choice.marker.allowsFlooring,
			map.buildable,
		),
	};
}

export interface PlaceFarmBuilding {
	readonly type: "farm-building-place";
	readonly locationIndex: number;
	readonly buildingType: string;
	readonly anchor: MapTile;
}

/** Only supported buildings with a generated interior can grant its items. */
export function buildingPlacementNeedsDefaults(name: string) {
	const choice = buildingPlacementChoice(name);
	return (
		choice !== undefined &&
		(choice.animalHouse || choice.data.name === "Shed") &&
		(choice.data.indoorItems?.length ?? 0) > 0
	);
}

/** Place a starter building after checking its footprint against the saved farm.
 * Buildings with built-in interior items need a resolved construction snapshot.
 * If the interior cannot be initialized, placement fails before adding the building.
 */
export function applyFarmBuildingPlacement(
	document: SaveDocument,
	action: PlaceFarmBuilding,
	map?: FarmMapRules,
	construction?: IndoorItemConstruction,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	const choice = buildingPlacementChoice(action.buildingType);
	if (
		!map ||
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		!choice
	)
		return Result.fail(locationError(issue("noBuilding")));

	// Recheck layout rules and saved collisions before constructing a building.
	const { marker, data, animalHouse } = choice;
	const problem = farmFootprintProblem(
		map,
		readFarmOccupancy(farm),
		buildingDestinationTiles(marker, action.anchor),
		marker.allowsFlooring,
		map.buildable,
	);
	if (problem !== undefined) return Result.fail(locationError(problem));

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
	if (
		indoors &&
		placeIndoorItems(indoors, data.indoorItems, construction).length > 0
	)
		return Result.fail(locationError(issue("buildingInterior")));

	(farm.buildings ??= []).push({
		$type: "StardewValley.Buildings.Building",
		id,
		buildingType: data.name,
		tileX: action.anchor.x,
		tileY: action.anchor.y,
		tilesWide: marker.width,
		tilesHigh: marker.height,
		humanDoor: { ...(data.humanDoor ?? { X: -1, Y: -1 }) },
		animalDoor: { ...(data.animalDoor ?? { X: -1, Y: -1 }) },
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
		description: {
			kind: "map-edit",
			edit: { action: "building", name: data.name },
		} as const,
		review: "standalone" as const,
	});
}
