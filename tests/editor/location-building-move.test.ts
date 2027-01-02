import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { expect } from "vitest";

import {
	applyFarmBuildingPlacement,
	previewFarmBuilding,
} from "../../src/lib/editor/locations/building-move.ts";
import { planFlooringPlacement } from "../../src/lib/editor/locations/flooring.ts";
import { applyFarmGroupEdit } from "../../src/lib/editor/locations/group-move.ts";
import { readFarmOccupancy } from "../../src/lib/editor/locations/placement.ts";
import { coopXml } from "../helpers/animalBuildings.ts";
import { makeFarmHistory } from "../helpers/farm-history.ts";
import { rulesForSavedFarm } from "../helpers/farm-map-rules.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { animalBuildingSaveXml } from "../integration/helpers/animal-building-save.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";

it.effect(
	"moves an occupied coop as one edit and rejects a blocked door approach",
	() =>
		Effect.gen(function* () {
			const document = parser.parse(animalBuildingSaveXml([coopXml()]));
			const locationIndex =
				document.SaveGame.locations?.findIndex(
					(location) => location?.$type === "StardewValley.Farm",
				) ?? -1;
			const farm = document.SaveGame.locations?.[locationIndex];
			if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
			const coop = farm.buildings?.[0];
			if (
				coop?.$type !== "StardewValley.Buildings.Building" ||
				coop.buildingType !== "Coop"
			)
				throw new Error("Missing coop");

			// Use deliberately clear saved ground with a barrier at the human door
			// of one candidate. The viewport independently validates the map tiles.
			farm.objects = [
				{
					key: { X: 51, Y: 28 },
					value: {
						$type: "StardewValley.Object",
						name: "Stone",
						itemId: "343",
					},
				},
			];
			// Flooring stays both under the coop and at its clear approach.
			farm.terrainFeatures = [
				{
					key: { X: 51, Y: 30 },
					value: { $type: "StardewValley.TerrainFeatures.Flooring" },
				},
				{
					key: { X: 51, Y: 32 },
					value: { $type: "StardewValley.TerrainFeatures.Flooring" },
				},
			];
			farm.largeTerrainFeatures = [];
			farm.resourceClumps = [];
			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;

			const request = {
				type: "farm-group-move",
				locationIndex,
				sources: [{ kind: "building", index: 0, x: 40, y: 20 }],
				anchor: { x: 40, y: 20 },
				destination: { x: 50, y: 25 },
			} as const;
			const blocked = yield* Effect.result(session.execute([request]));
			expect(Result.isFailure(blocked)).toBe(true);
			expect((yield* session.snapshot).document).toEqual(before.document);

			yield* session.execute([{ ...request, destination: { x: 50, y: 29 } }]);
			const moved = yield* session.snapshot;
			const movedFarm = moved.document.SaveGame.locations?.[locationIndex];
			expect(
				movedFarm?.$type === "StardewValley.Farm" && movedFarm.buildings?.[0],
			).toEqual({ ...coop, tileX: 50, tileY: 29 });
			expect(
				movedFarm?.$type === "StardewValley.Farm" && movedFarm.animals,
			).toEqual(farm.animals);
			expect(
				movedFarm?.$type === "StardewValley.Farm" && movedFarm.terrainFeatures,
			).toEqual(farm.terrainFeatures);
			expect(moved.identities).toEqual(before.identities);

			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"places a finished coop with a fresh empty interior and charges no materials or gold",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const farm = { $type: "StardewValley.Farm", name: "Farm" } as const;
			document.SaveGame.locations = [farm];
			const anchor = { x: 1, y: 1 };
			const grid = new Set(Array.from({ length: 100 }, (_, index) => index));
			const map = {
				width: 10,
				height: 10,
				buildable: grid,
				placement: new Set(grid),
			};
			const occupancy = readFarmOccupancy(farm);
			map.placement.delete(42);
			expect(
				previewFarmBuilding(map, occupancy, anchor, "Coop")?.problem?.message,
			).toContain("entrance");
			map.placement.add(42);
			expect(
				previewFarmBuilding(map, occupancy, anchor, "Coop")?.problem?.message,
			).toBeUndefined();

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-building-place",
				locationIndex: 0,
				buildingType: "Coop",
				anchor,
			} as const;
			yield* session.execute([command]);
			// Reusing the same anchor rejects the whole second operation.
			yield* session.execute([command]).pipe(Effect.flip);
			const saved = parser.parse(
				exportDocument((yield* session.snapshot).document),
			);
			const placed = saved.SaveGame.locations?.[0];
			if (placed?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(placed.buildings).toHaveLength(1);
			expect(placed.buildings?.[0]).toMatchObject({
				$type: "StardewValley.Buildings.Building",
				buildingType: "Coop",
				daysOfConstructionLeft: 0,
				daysUntilUpgrade: 0,
				currentOccupants: 0,
				tileX: 1,
				tileY: 1,
				indoors: {
					$type: "StardewValley.AnimalHouse",
					animalLimit: 4,
					objects: [{ key: { X: 3, Y: 3 }, value: { itemId: "99" } }],
				},
			});
			expect((yield* session.snapshot).document.SaveGame.player).toEqual(
				before.document.SaveGame.player,
			);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it("keeps an existing coop's approach clear across Place and Move", () => {
	const document = documentFixture();
	const farm = {
		$type: "StardewValley.Farm",
		name: "Farm",
		buildings: [
			{
				$type: "StardewValley.Buildings.Building",
				buildingType: "Coop",
				tileX: 1,
				tileY: 1,
				tilesWide: 6,
				tilesHigh: 3,
				humanDoor: { X: 1, Y: 2 },
				animalDoor: { X: 2, Y: 2 },
			},
		],
		objects: [
			{
				key: { X: 0, Y: 0 },
				value: { $type: "StardewValley.Object", itemId: "390" },
			},
		],
	} satisfies NonNullable<typeof document.SaveGame.locations>[number];
	document.SaveGame.locations = [farm];
	const entrance = { x: 2, y: 4 };
	const grid = new Set(Array.from({ length: 100 }, (_, index) => index));
	const map = { width: 10, height: 10, buildable: grid, placement: grid };
	const occupancy = readFarmOccupancy(farm);
	const before = structuredClone(document);

	// A shed footprint or relocated stone would close the saved entrance.
	expect(
		previewFarmBuilding(map, occupancy, entrance, "Shed")?.problem?.message,
	).toContain("Coop entrance approach");
	expect(
		Result.isFailure(
			applyFarmBuildingPlacement(
				document,
				{
					type: "farm-building-place",
					locationIndex: 0,
					buildingType: "Shed",
					anchor: entrance,
				},
				rulesForSavedFarm(document, 0),
			),
		),
	).toBe(true);
	expect(
		Result.isFailure(
			applyFarmGroupEdit(
				document,
				{
					type: "farm-group-move",
					locationIndex: 0,
					sources: [{ kind: "object", index: 0, x: 0, y: 0 }],
					anchor: { x: 0, y: 0 },
					destination: entrance,
				},
				undefined,
				rulesForSavedFarm(document, 0),
			),
		),
	).toBe(true);
	expect(document).toEqual(before);

	// A walkable path can occupy the same tile as the approach.
	expect(
		planFlooringPlacement(
			map,
			occupancy,
			[],
			{
				left: entrance.x,
				right: entrance.x,
				top: entrance.y,
				bottom: entrance.y,
			},
			"8",
			{ kind: "empty" },
		).tiles,
	).toHaveLength(1);
});
