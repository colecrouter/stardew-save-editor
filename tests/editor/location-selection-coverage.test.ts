import { expect, it } from "vitest";

import buildings from "$generated/buildings.json";

import type {
	T_StardewValley_Buildings_Building,
	T_StardewValley_Object,
	T_StardewValley_Objects_Furniture,
	T_StardewValley_TerrainFeatures_LargeTerrainFeature,
	T_StardewValley_TerrainFeatures_ResourceClump,
	T_StardewValley_TerrainFeatures_TerrainFeature,
} from "../../generated/save-format/save.ts";
import {
	readFarmMoveMembers,
	summarizeFarmGroupSelection,
} from "../../src/lib/editor/locations/group-move.ts";
import { readFarmTerrain } from "../../src/lib/editor/locations/terrain.ts";

it("accounts for the full footprints of records touched by the selection", () => {
	const farm: Parameters<typeof readFarmMoveMembers>[0] = {
		$type: "StardewValley.Farm",
		objects: [
			{
				key: { X: 3, Y: 2 },
				value: {
					$type: "StardewValley.Object",
					itemId: "390",
					name: "Stone",
				},
			},
		],
		terrainFeatures: [
			{
				key: { X: 3, Y: 2 },
				value: {
					$type: "StardewValley.TerrainFeatures.Flooring",
					whichFloor: "0",
				},
			},
			{
				key: { X: 6, Y: 2 },
				value: { $type: "StardewValley.TerrainFeatures.Grass" },
			},
		],
		resourceClumps: [
			{
				$type: "StardewValley.TerrainFeatures.ResourceClump",
				tile: { X: 2, Y: 3 },
				parentSheetIndex: 600,
				width: 2,
				height: 2,
			},
		],
	};
	const members = readFarmMoveMembers(farm);
	const terrain = readFarmTerrain(farm);
	const scope = { left: 3, top: 2, right: 3, bottom: 3 };

	// Flooring shares the stone's tile. Touching the clump edge selects the
	// full clump, and the stone still blocks the whole copy.
	const summary = summarizeFarmGroupSelection(scope, members, terrain, false);
	expect(summary.members.map(({ kind }) => kind)).toEqual([
		"object",
		"flooring",
		"clump",
	]);
	expect(summary.staying.size).toBe(0);
	expect(summary.move).toMatchObject({
		operation: "move",
		status: "needs-destination",
		count: 3,
	});
	expect(summary.copy).toMatchObject({
		operation: "copy",
		status: "blocked",
		count: 0,
	});
	expect([...summary.copy.problems]).toEqual([
		"Stone is not supported by Copy.",
	]);

	// Unknown geometry blocks the whole operation, even when known members fit.
	const incomplete = summarizeFarmGroupSelection(
		{ left: 0, top: 0, right: 7, bottom: 7 },
		members,
		terrain,
		true,
	);
	expect(incomplete.counts.terrain).toBe(1);
	expect(incomplete.move.count).toBe(0);
	expect([...incomplete.move.problems]).toContain(
		"Some saved records have unknown footprints.",
	);
});

// Keep each recognized save class visible when the generated codec grows. These
// are coverage notes. Runtime policies still decide eligibility from saved state
// and the collection that owns the record.
type LocationRecord =
	| T_StardewValley_Buildings_Building
	| T_StardewValley_Object
	| T_StardewValley_Objects_Furniture
	| T_StardewValley_TerrainFeatures_LargeTerrainFeature
	| T_StardewValley_TerrainFeatures_ResourceClump
	| T_StardewValley_TerrainFeatures_TerrainFeature;

const reviewedClasses = {
	"StardewValley.Buildings.Barn": "Building definition selects capabilities",
	"StardewValley.Buildings.Building":
		"Building definition selects capabilities",
	"StardewValley.Buildings.Coop": "Building definition selects capabilities",
	"StardewValley.Buildings.FishPond":
		"Building definition selects capabilities",
	"StardewValley.Buildings.GreenhouseBuilding":
		"Building definition selects capabilities",
	"StardewValley.Buildings.JunimoHut":
		"Building definition selects capabilities",
	"StardewValley.Buildings.Mill": "Building definition selects capabilities",
	"StardewValley.Buildings.PetBowl": "Building definition selects capabilities",
	"StardewValley.Buildings.ShippingBin":
		"Building definition selects capabilities",
	"StardewValley.Buildings.Stable": "Building definition selects capabilities",
	"StardewValley.Fence": "Supported placed subtype",
	"StardewValley.Object": "Item ID selects capabilities",
	"StardewValley.Objects.BedFurniture": "Move only in furniture list",
	"StardewValley.Objects.BreakableContainer": "Unsupported placed subtype",
	"StardewValley.Objects.Cask": "Needs location-aware transfer",
	"StardewValley.Objects.Chest": "Local and shared ownership",
	"StardewValley.Objects.ColoredObject": "Item ID selects capabilities",
	"StardewValley.Objects.CrabPot": "Needs water-aware transfer",
	"StardewValley.Objects.FishTankFurniture":
		"Portable transfer in furniture list",
	"StardewValley.Objects.Furniture": "Portable transfer in furniture list",
	"StardewValley.Objects.IndoorPot": "Empty pot transfer",
	"StardewValley.Objects.ItemPedestal": "Unsupported placed subtype",
	"StardewValley.Objects.Mannequin": "Unsupported placed subtype",
	"StardewValley.Objects.MiniJukebox": "Location counter and track",
	"StardewValley.Objects.Phone": "Supported placed subtype",
	"StardewValley.Objects.RandomizedPlantFurniture":
		"Portable transfer in furniture list",
	"StardewValley.Objects.Sign": "Supported placed subtype",
	"StardewValley.Objects.StorageFurniture":
		"Portable transfer in furniture list",
	"StardewValley.Objects.TV": "Portable transfer in furniture list",
	"StardewValley.Objects.Trinkets.Trinket": "Unsupported placed subtype",
	"StardewValley.Objects.Wallpaper": "Unsupported placed subtype",
	"StardewValley.Objects.WoodChipper": "Supported placed subtype",
	"StardewValley.Objects.Workbench": "Supported placed subtype",
	"StardewValley.TerrainFeatures.Bush": "Terrain policy checks saved state",
	"StardewValley.TerrainFeatures.CosmeticPlant": "Stays in place",
	"StardewValley.TerrainFeatures.Flooring": "Terrain policy checks saved state",
	"StardewValley.TerrainFeatures.FruitTree":
		"Terrain policy checks saved state",
	"StardewValley.TerrainFeatures.GiantCrop":
		"Terrain policy checks saved state",
	"StardewValley.TerrainFeatures.Grass": "Terrain policy checks saved state",
	"StardewValley.TerrainFeatures.HoeDirt": "Transfers with crop and amendments",
	"StardewValley.TerrainFeatures.ResourceClump":
		"Terrain policy checks saved state",
	"StardewValley.TerrainFeatures.Tree": "Transfers with tapper",
	"StardewValley.Torch": "Supported placed subtype",
} satisfies Record<Exclude<LocationRecord["$type"], "$unknown">, string>;

it("covers each generated building definition independently of its saved class", () => {
	// Unlisted buildings require a policy review even when the codec reuses an
	// existing saved class for the new definition.
	expect(buildings.map(({ name }) => name).sort()).toEqual([
		"Barn",
		"Big Barn",
		"Big Coop",
		"Big Shed",
		"Cabin",
		"Coop",
		"Deluxe Barn",
		"Deluxe Coop",
		"Desert Obelisk",
		"Earth Obelisk",
		"Farmhouse",
		"Fish Pond",
		"Gold Clock",
		"Greenhouse",
		"Island Obelisk",
		"Junimo Hut",
		"Mill",
		"Pet Bowl",
		"Shed",
		"Shipping Bin",
		"Silo",
		"Slime Hutch",
		"Stable",
		"Water Obelisk",
		"Well",
	]);
	expect(Object.keys(reviewedClasses)).not.toContain("$unknown");
});
