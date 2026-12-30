import {
	describeFarmBuilding,
	describeGroupMoveBuilding,
	vanillaCoopTiers,
} from "./building-move.ts";
import { editableFlooringMaterial, flooringMaterialName } from "./flooring.ts";
import type { EditFarmGroup, FarmMoveMember } from "./group-move.ts";
import type { MapTile } from "./interaction.ts";
import {
	chestTransfer,
	jukeboxTransfer,
	ordinaryObjectTransfer,
	type PlacedObject,
} from "./object-transfer.ts";
import { hasIndependentOwnedState } from "./owned-state.ts";
import type { readFarmOccupancy } from "./placement.ts";
import { issue } from "./problems.ts";

type Farm = Parameters<typeof readFarmOccupancy>[0];
type Building = NonNullable<NonNullable<Farm["buildings"]>[number]>;
type TerrainEntry = NonNullable<Farm["terrainFeatures"]>[number];

/** Resolve against a saved record and describe its claims before any write. */
export interface TransferPolicy<Source, Context = undefined> {
	readonly selectors: readonly string[];
	describe(
		source: Source,
		index: number,
		context?: Context,
	): FarmMoveMember | undefined;
	apply(
		source: Source,
		destination: MapTile,
		operation: EditFarmGroup["type"],
		farm: Farm,
	): void;
}

function indexPolicies<Source, Context>(
	policies: readonly TransferPolicy<Source, Context>[],
) {
	const index = new Map<string, TransferPolicy<Source, Context>>();
	for (const policy of policies) {
		for (const selector of policy.selectors) {
			// Ambiguous ownership is a configuration error regardless of list order.
			if (index.has(selector))
				throw new Error(`Duplicate transfer policy selector: ${selector}`);
			index.set(selector, policy);
		}
	}
	return index;
}

/** Update only the exterior anchor so the existing interior keeps its identity. */
function moveBuildingAnchor(building: Building, destination: MapTile) {
	if (building.$type === "$unknown") return;
	building.tileX = destination.x;
	building.tileY = destination.y;
}

const ordinaryBuilding: TransferPolicy<Building> = {
	selectors: [],
	describe(building, index) {
		const marker = describeGroupMoveBuilding(building, index);
		return marker && { ...marker, kind: "building", copyable: false };
	},
	apply(building, destination, operation) {
		if (operation === "farm-group-move")
			moveBuildingAnchor(building, destination);
	},
};

/** Prepare the exact state eligible for copying. Residents and their roster
 * stay in the original, while every retained saved field is checked. */
function coopCopyState(building: Exclude<Building, { $type: "$unknown" }>) {
	const indoor = building.indoors;
	if (
		indoor?.$type !== "StardewValley.AnimalHouse" ||
		(building.nonInstancedIndoorsName ?? "") !== "" ||
		(indoor.buildings?.length ?? 0) !== 0 ||
		(indoor.characters?.length ?? 0) !== 0
	)
		return undefined;
	return {
		...building,
		currentOccupants: 0,
		indoors: {
			...indoor,
			animals: [],
			...(indoor.Animals == null ? {} : { Animals: [] }),
			animalsThatLiveHere: [],
		},
	};
}

const coop: TransferPolicy<Building> = {
	selectors: vanillaCoopTiers,
	describe(building, index) {
		const marker = describeFarmBuilding(building, index);
		if (!marker || building.$type === "$unknown") return undefined;
		const copyState =
			marker.moveReason === undefined ? coopCopyState(building) : undefined;
		const copyable =
			copyState !== undefined && hasIndependentOwnedState(copyState);
		return { ...marker, kind: "building", copyable };
	},
	apply(building, destination, operation, farm) {
		if (operation === "farm-group-move") {
			// The game reconnects the interior warps and animal home references
			// on load. Keep the interior, residents, and Storage paths intact.
			moveBuildingAnchor(building, destination);
			return;
		}
		if (building.$type === "$unknown") return;
		// A copy has independent entrances and storage. Keep the layout and
		// owned contents, and leave the original residents in their home.
		const copyState = coopCopyState(building);
		if (copyState === undefined) return;
		const value = structuredClone(copyState);
		const indoor = value.indoors;
		const id = globalThis.crypto.randomUUID();
		value.id = id;
		value.tileX = destination.x;
		value.tileY = destination.y;
		indoor.uniqueName = `${indoor.name ?? value.buildingType ?? "Coop"}${id}`;
		farm.buildings?.push(value);
	},
};

const flooring: TransferPolicy<TerrainEntry> = {
	selectors: ["StardewValley.TerrainFeatures.Flooring"],
	describe({ key, value }, index) {
		if (
			value.$type !== "StardewValley.TerrainFeatures.Flooring" ||
			key.X === undefined ||
			key.Y === undefined
		)
			return undefined;
		// A known material with vanilla state travels as one flooring claim.
		const name = flooringMaterialName(value.whichFloor);
		const supported = editableFlooringMaterial(value) !== undefined;
		return {
			kind: "flooring",
			index,
			name: name ?? "Flooring",
			x: key.X,
			y: key.Y,
			width: 1,
			height: 1,
			copyable: supported,
			moveReason: supported ? undefined : issue("floorData"),
		};
	},
	apply(entry, destination, operation, farm) {
		// The dictionary key owns the position. Preserve the saved material
		// and tile variant on both a move and a copy.
		const key = { ...entry.key, X: destination.x, Y: destination.y };
		if (operation === "farm-group-copy")
			farm.terrainFeatures?.push({ ...structuredClone(entry), key });
		else entry.key = key;
	},
};

// Exact saved selectors take precedence over the building family fallback.
const policies = {
	building: indexPolicies([coop]),
	object: indexPolicies([chestTransfer, jukeboxTransfer]),
	terrain: indexPolicies([flooring]),
};

export function buildingTransferPolicy(building: Building) {
	const name =
		building.$type === "$unknown" ? "" : (building.buildingType ?? "");
	return policies.building.get(name) ?? ordinaryBuilding;
}

export function terrainTransferPolicy(entry: TerrainEntry) {
	return policies.terrain.get(entry.value.$type);
}

// The saved discriminator selects special ownership rules. Ordinary machines,
// fences and unsupported variants use the default placed-object policy.
export function objectTransferPolicy(entry: PlacedObject) {
	return policies.object.get(entry.value.$type) ?? ordinaryObjectTransfer;
}
