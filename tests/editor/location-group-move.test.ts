import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { expect } from "vitest";

import { makeHistorySession } from "../../src/lib/editor/history.ts";
import {
	barnXml,
	coopXml,
	withAnimalBuildings,
} from "../helpers/animalBuildings.ts";
import { parser } from "../helpers/editor-document.ts";
import { fixtureXml } from "./fixtures";

it.effect(
	"slides a coop, lit fence, processing machine and filled chest together and rejects a blocked member atomically",
	() =>
		Effect.gen(function* () {
			const document = parser.parse(
				withAnimalBuildings(fixtureXml, [coopXml()]),
			);
			const locationIndex =
				document.SaveGame.locations?.findIndex(
					(row) => row?.$type === "StardewValley.Farm",
				) ?? -1;
			const farm = document.SaveGame.locations?.[locationIndex];
			if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
			const coop = farm.buildings?.[0];
			if (!coop || coop.$type === "$unknown") throw new Error("Missing coop");

			farm.objects = [
				{
					key: { X: 47, Y: 21 },
					value: {
						$type: "StardewValley.Objects.Chest",
						name: "Stone Chest",
						itemId: "232",
						playerChest: true,
						items: [{ $type: "StardewValley.Object", itemId: "388", stack: 7 }],
					},
				},
				{
					key: { X: 48, Y: 21 },
					value: {
						$type: "StardewValley.Fence",
						name: "Wood Fence",
						itemId: "322",
						heldObject: {
							$type: "StardewValley.Torch",
							itemId: "93",
							tileLocation: { X: 48, Y: 21 },
						},
					},
				},
				{
					key: { X: 50, Y: 21 },
					value: { $type: "StardewValley.Object", name: "Stone" },
				},
				{
					key: { X: 47, Y: 22 },
					value: {
						$type: "StardewValley.Object",
						name: "Furnace",
						bigCraftable: true,
						itemId: "13",
						minutesUntilReady: 60,
						heldObject: {
							$type: "StardewValley.Object",
							itemId: "334",
							stack: 1,
						},
					},
				},
			];
			farm.terrainFeatures = [
				{
					key: { X: 49, Y: 21 },
					value: {
						$type: "StardewValley.TerrainFeatures.Flooring",
						whichFloor: "8",
					},
				},
			];
			farm.largeTerrainFeatures = [];
			farm.resourceClumps = [];
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const request = {
				type: "farm-group-move",
				anchor: { x: 40, y: 20 },
				locationIndex,
				sources: [
					{ kind: "building", index: 0, x: 40, y: 20 },
					{ kind: "object", index: 0, x: 47, y: 21 },
					{ kind: "object", index: 1, x: 48, y: 21 },
					{ kind: "object", index: 3, x: 47, y: 22 },
				],
			} as const;

			// Two tiles east place the fence on a stone. One tile east reuses the
			// coop and fence's vacated tiles while preserving the path under the fence.
			const rejected = yield* Effect.result(
				session.execute([{ ...request, destination: { x: 42, y: 20 } }]),
			);
			expect(Result.isFailure(rejected)).toBe(true);
			expect((yield* session.snapshot).document).toEqual(before.document);
			yield* session.execute([{ ...request, destination: { x: 41, y: 20 } }]);
			const moved = yield* session.snapshot;
			const movedFarm = moved.document.SaveGame.locations?.[locationIndex];
			if (movedFarm?.$type !== "StardewValley.Farm")
				throw new Error("Missing moved farm");
			expect(movedFarm.buildings?.[0]).toEqual({
				...coop,
				tileX: 41,
				tileY: 20,
			});
			expect(movedFarm.objects?.map(({ key }) => key)).toEqual([
				{ X: 48, Y: 21 },
				{ X: 49, Y: 21 },
				{ X: 50, Y: 21 },
				{ X: 48, Y: 22 },
			]);
			expect(movedFarm.objects?.[0]?.value).toMatchObject({
				items: [{ itemId: "388", stack: 7 }],
			});
			expect(movedFarm.objects?.[1]?.value).toMatchObject({
				heldObject: { tileLocation: { X: 49, Y: 21 } },
			});
			expect(movedFarm.objects?.[3]?.value).toMatchObject({
				minutesUntilReady: 60,
				heldObject: { itemId: "334", stack: 1 },
			});
			expect(movedFarm.terrainFeatures).toEqual(farm.terrainFeatures);
			expect(moved.identities).toEqual(before.identities);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"uses the selection corner and translates a barn, path, and furniture in one move",
	() =>
		Effect.gen(function* () {
			const document = parser.parse(
				withAnimalBuildings(fixtureXml, [barnXml()]),
			);
			const locationIndex =
				document.SaveGame.locations?.findIndex(
					(row) => row?.$type === "StardewValley.Farm",
				) ?? -1;
			const farm = document.SaveGame.locations?.[locationIndex];
			if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
			const barn = farm.buildings?.[0];
			if (!barn || barn.$type === "$unknown") throw new Error("Missing barn");
			farm.objects = [];
			farm.largeTerrainFeatures = [];
			farm.resourceClumps = [];
			farm.terrainFeatures = [
				{
					key: { X: 58, Y: 21 },
					value: {
						$type: "StardewValley.TerrainFeatures.Flooring",
						whichFloor: "8",
						whichView: 2,
					},
				},
			];
			farm.furniture = [
				{
					$type: "StardewValley.Objects.Furniture",
					name: "Bench",
					tileLocation: { X: 58, Y: 21 },
					boundingBox: { X: 58 * 64 + 8, Y: 21 * 64, Width: 64, Height: 128 },
					currentRotation: 1,
				},
			];
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			// The barn extends one tile to the left of the selection. The path
			// and bench share a tile, and the bench retains its pixel offset.
			yield* session.execute([
				{
					type: "farm-group-move",
					locationIndex,
					anchor: { x: 51, y: 19 },
					destination: { x: 61, y: 29 },
					sources: [
						{ kind: "building", index: 0, x: 50, y: 20 },
						{ kind: "flooring", index: 0, x: 58, y: 21 },
						{ kind: "furniture", index: 0, x: 58, y: 21 },
					],
				},
			]);
			const moved = (yield* session.snapshot).document.SaveGame.locations?.[
				locationIndex
			];
			if (moved?.$type !== "StardewValley.Farm")
				throw new Error("Missing moved farm");
			expect(moved.buildings?.[0]).toEqual({ ...barn, tileX: 60, tileY: 30 });
			expect(moved.terrainFeatures?.[0]).toMatchObject({
				key: { X: 68, Y: 31 },
				value: { whichFloor: "8", whichView: 2 },
			});
			expect(moved.furniture?.[0]).toMatchObject({
				tileLocation: { X: 68, Y: 31 },
				boundingBox: { X: 68 * 64 + 8, Y: 31 * 64, Width: 64, Height: 128 },
				currentRotation: 1,
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);
