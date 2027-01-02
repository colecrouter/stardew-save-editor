import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { expect } from "vitest";

import {
	farmGroupMoveProblem,
	farmMoveCells,
	previewFarmGroupMove,
	readFarmMoveMembers,
} from "../../src/lib/editor/locations/group-move.ts";
import { readFarmOccupancy } from "../../src/lib/editor/locations/placement.ts";
import { barnXml, coopXml } from "../helpers/animalBuildings.ts";
import { makeFarmHistory } from "../helpers/farm-history.ts";
import { applyWithFarmRules } from "../helpers/farm-map-rules.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { animalBuildingSaveXml } from "../integration/helpers/animal-building-save.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";

it("uses exterior claims only for building records, regardless of object names", () => {
	const anchor = { x: 1, y: 1 };
	const member = {
		kind: "object",
		index: 0,
		name: "Farmhouse",
		...anchor,
		width: 1,
		height: 1,
	} as const;
	// A custom display name cannot add a mailbox or an approach to an object.
	expect(farmMoveCells([member], anchor, { x: 3, y: 3 })).toEqual([
		{ member, x: 3, y: 3, door: false, outside: false },
	]);
});

it.effect(
	"slides a coop, lit fence, processing machine and filled chest together and rejects a blocked member atomically",
	() =>
		Effect.gen(function* () {
			const document = parser.parse(animalBuildingSaveXml([coopXml()]));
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
			const session = yield* makeFarmHistory(document);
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
			const document = parser.parse(animalBuildingSaveXml([barnXml()]));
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
					defaultBoundingBox: {
						X: 58 * 64 + 8,
						Y: 21 * 64,
						Width: 128,
						Height: 64,
						Location: { X: 58 * 64 + 8, Y: 21 * 64 },
					},
					currentRotation: 1,
				},
			];
			const session = yield* makeFarmHistory(document);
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
				defaultBoundingBox: {
					X: 68 * 64 + 8,
					Y: 31 * 64,
					Width: 128,
					Height: 64,
					Location: { X: 68 * 64 + 8, Y: 31 * 64 },
				},
				currentRotation: 1,
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"copies a fence and path together, blocking overlap and preserving the source through Undo",
	() =>
		Effect.gen(function* () {
			const document = parser.parse(animalBuildingSaveXml([]));
			const locationIndex =
				document.SaveGame.locations?.findIndex(
					(row) => row?.$type === "StardewValley.Farm",
				) ?? -1;
			const farm = document.SaveGame.locations?.[locationIndex];
			if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");

			farm.objects = [
				{
					key: { X: 3, Y: 2 },
					value: { $type: "StardewValley.Fence", itemId: "322" },
				},
			];
			farm.terrainFeatures = [
				{
					key: { X: 3, Y: 2 },
					value: {
						$type: "StardewValley.TerrainFeatures.Flooring",
						whichFloor: "8",
					},
				},
			];
			farm.furniture = [];
			farm.largeTerrainFeatures = [];
			farm.resourceClumps = [];
			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const action = {
				type: "farm-group-copy",
				locationIndex,
				anchor: { x: 2, y: 2 },
				sources: [
					{ kind: "object", index: 0, x: 3, y: 2 },
					{ kind: "flooring", index: 0, x: 3, y: 2 },
				],
			} as const;
			// The empty margin is preserved at the destination. The source fence
			// and path remain in their dictionaries after the new copies are added.
			yield* session.execute([{ ...action, destination: { x: 6, y: 2 } }]);
			const after = (yield* session.snapshot).document.SaveGame.locations?.[
				locationIndex
			];
			if (after?.$type !== "StardewValley.Farm")
				throw new Error("Missing copied farm");
			expect(after.objects?.map(({ key }) => key)).toEqual([
				{ X: 3, Y: 2 },
				{ X: 7, Y: 2 },
			]);
			expect(after.terrainFeatures?.map(({ key }) => key)).toEqual([
				{ X: 3, Y: 2 },
				{ X: 7, Y: 2 },
			]);
			const overlap = yield* Effect.result(
				session.execute([{ ...action, destination: { x: 6, y: 2 } }]),
			);
			expect(Result.isFailure(overlap)).toBe(true);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"copies coop layout, storage and production state with fresh identities and no animals",
	() =>
		Effect.gen(function* () {
			const document = parser.parse(animalBuildingSaveXml([coopXml()]));
			const locationIndex =
				document.SaveGame.locations?.findIndex(
					(row) => row?.$type === "StardewValley.Farm",
				) ?? -1;
			const farm = document.SaveGame.locations?.[locationIndex];
			if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
			const coop = farm.buildings?.[0];
			if (
				coop?.$type !== "StardewValley.Buildings.Building" ||
				coop.indoors?.$type !== "StardewValley.AnimalHouse"
			)
				throw new Error("Missing coop");
			farm.buildings = [coop];
			const chest = {
				$type: "StardewValley.Objects.Chest",
				itemId: "130",
				playerChest: true,
				items: [{ $type: "StardewValley.Object", itemId: "388", stack: 7 }],
			} as const;
			coop.indoors.objects = [
				...(coop.indoors.objects ?? []),
				{ key: { X: 1, Y: 1 }, value: { ...chest, items: [...chest.items] } },
			];
			farm.objects = [
				{ key: { X: 47, Y: 20 }, value: { ...chest, items: [...chest.items] } },
				{
					key: { X: 48, Y: 20 },
					value: {
						$type: "StardewValley.Object",
						itemId: "13",
						bigCraftable: true,
						minutesUntilReady: 50,
						heldObject: { $type: "StardewValley.Object", itemId: "334" },
					},
				},
				{
					key: { X: 49, Y: 20 },
					value: {
						$type: "StardewValley.Fence",
						itemId: "325",
						isGate: true,
						gatePosition: 88,
					},
				},
			];
			// Copy the flooring underneath the chest through the same group plan.
			farm.terrainFeatures = [
				{
					key: { X: 47, Y: 20 },
					value: {
						$type: "StardewValley.TerrainFeatures.Flooring",
						whichFloor: "8",
						whichView: 2,
					},
				},
			];
			farm.largeTerrainFeatures = [];
			farm.resourceClumps = [];
			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const index = coop.indoors.objects.length - 1;

			// The copies retain nested state, while resident and Storage identity
			// belong to the independently addressable originals and copies.
			yield* session.execute([
				{
					type: "farm-group-copy",
					locationIndex,
					anchor: { x: 40, y: 20 },
					destination: { x: 60, y: 30 },
					sources: [
						{ kind: "building", index: 0, x: 40, y: 20 },
						{ kind: "object", index: 0, x: 47, y: 20 },
						{ kind: "object", index: 1, x: 48, y: 20 },
						{ kind: "object", index: 2, x: 49, y: 20 },
						{ kind: "flooring", index: 0, x: 47, y: 20 },
					],
				},
			]);
			const snapshot = yield* session.snapshot;
			const after = snapshot.document.SaveGame.locations?.[locationIndex];
			if (after?.$type !== "StardewValley.Farm")
				throw new Error("Missing copied farm");
			const copy = after.buildings?.[1];
			if (
				copy?.$type !== "StardewValley.Buildings.Building" ||
				copy.indoors?.$type !== "StardewValley.AnimalHouse"
			)
				throw new Error("Missing copied coop");
			expect(copy.id).not.toBe(coop.id);
			expect(copy.indoors.uniqueName).not.toBe(coop.indoors.uniqueName);
			expect(copy.indoors.objects).toEqual(coop.indoors.objects);
			expect(copy.indoors.animalsThatLiveHere).toEqual([]);
			expect(copy.indoors.animals).toEqual([]);
			expect(after.buildings?.[0]).toEqual(coop);
			expect(after.animals).toEqual(farm.animals);
			expect(after.terrainFeatures).toMatchObject([
				{ key: { X: 47, Y: 20 }, value: { whichFloor: "8", whichView: 2 } },
				{ key: { X: 67, Y: 30 }, value: { whichFloor: "8", whichView: 2 } },
			]);
			expect(after.objects?.[3]?.value).toMatchObject(chest);
			expect(after.objects?.[4]?.value).toMatchObject({
				minutesUntilReady: 50,
				heldObject: { itemId: "334" },
			});
			expect(after.objects?.[5]?.value).toMatchObject({ gatePosition: 88 });
			const original =
				snapshot.identities[
					`chest:locations.${locationIndex}.buildings.0.indoors.objects.${index}`
				];
			const copied =
				snapshot.identities[
					`chest:locations.${locationIndex}.buildings.1.indoors.objects.${index}`
				];
			expect(original).toHaveLength(36);
			expect(copied).toHaveLength(36);
			expect(copied?.some((id) => original?.includes(id) === true)).toBe(false);
			yield* session.undo;
			const undone = yield* session.snapshot;
			expect(undone.document).toEqual(before.document);
			expect(undone.identities).toEqual(before.identities);
		}),
);

it.effect(
	"moves and copies cultivated soil with crop state and keeps existing layers together",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const planted = {
				$type: "StardewValley.TerrainFeatures.HoeDirt",
				Tile: { X: 1, Y: 0 },
				state: 1,
				fertilizer: "(O)368",
				crop: { seedIndex: "472", currentPhase: 2, dayOfCurrentPhase: 1 },
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: { X: 2, Y: 0 },
						value: {
							$type: "StardewValley.Object",
							itemId: "12",
							bigCraftable: true,
						},
					},
				],
				terrainFeatures: [
					{ key: { X: 1, Y: 0 }, value: planted },
					{
						key: { X: 2, Y: 0 },
						value: { $type: "StardewValley.TerrainFeatures.HoeDirt" },
					},
					{
						key: { X: 7, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.Flooring",
							whichFloor: "8",
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const members = readFarmMoveMembers(farm).filter(({ x }) => x < 3);
			const anchor = { x: 1, y: 0 };
			const destination = { x: 2, y: 0 };
			const occupancy = readFarmOccupancy(farm);
			const map = {
				width: 8,
				height: 1,
				placement: new Set([1, 2, 3, 4, 5, 6, 7]),
				buildable: new Set([1, 2, 3, 4, 5, 6, 7]),
				diggable: new Set([1, 2, 4, 5, 6]),
				noSprinklers: new Set<number>(),
			};

			// The soil and its keg vacate the old tile together on Move,
			// but Copy cannot claim it. Tilled soil needs a diggable tile and
			// cannot be written over flooring.
			const movePreview = previewFarmGroupMove(
				members,
				anchor,
				destination,
				occupancy,
				map,
			);
			expect(movePreview.problem?.message).toContain("blocked by the farm map");
			expect([...movePreview.blockedTiles]).toEqual(["3,0"]);
			map.diggable.add(3);
			expect(
				farmGroupMoveProblem(members, anchor, destination, occupancy, map),
			).toBeUndefined();
			const copyPreview = previewFarmGroupMove(
				members,
				anchor,
				destination,
				occupancy,
				map,
				"copy",
			);
			expect(copyPreview.problem?.message).toBeDefined();
			expect([...copyPreview.blockedTiles]).toEqual(["2,0"]);
			expect(
				farmGroupMoveProblem(members, anchor, { x: 6, y: 0 }, occupancy)
					?.message,
			).toContain("flooring");

			// Both the map mask and saved occupancy can block tiles in one
			// preview. The shared tile appears once regardless of its layers.
			map.diggable.delete(6);
			map.diggable.add(7);
			const mixedPreview = previewFarmGroupMove(
				members,
				anchor,
				{ x: 6, y: 0 },
				occupancy,
				map,
			);
			expect([...mixedPreview.blockedTiles]).toEqual(["6,0", "7,0"]);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			yield* session.execute([
				{
					type: "farm-group-move",
					locationIndex: 0,
					sources: members,
					anchor,
					destination,
				},
			]);
			const moved = yield* session.snapshot;
			const movedFarm = moved.document.SaveGame.locations?.[0];
			if (movedFarm?.$type !== "StardewValley.Farm")
				throw Error("Missing farm");
			expect(movedFarm.objects?.[0]?.key).toEqual({ X: 3, Y: 0 });
			expect(movedFarm.terrainFeatures?.[0]).toEqual({
				key: { X: 2, Y: 0 },
				value: { ...planted, Tile: { X: 2, Y: 0 } },
			});

			yield* session.execute([
				{
					type: "farm-group-copy",
					locationIndex: 0,
					sources: readFarmMoveMembers(movedFarm).filter(({ x }) => x < 4),
					anchor: destination,
					destination: { x: 4, y: 0 },
				},
			]);
			const copied = yield* session.snapshot;
			const copiedFarm = copied.document.SaveGame.locations?.[0];
			if (copiedFarm?.$type !== "StardewValley.Farm")
				throw Error("Missing farm");
			expect(copiedFarm.terrainFeatures?.[3]).toEqual({
				key: { X: 4, Y: 0 },
				value: { ...planted, Tile: { X: 4, Y: 0 } },
			});
			expect(copiedFarm.objects?.[1]?.key).toEqual({ X: 5, Y: 0 });
			yield* session.execute([
				{
					type: "farm-soil-edit",
					locationIndex: 0,
					action: "remove-crops",
					tiles: [{ x: 4, y: 0 }],
				},
			]);
			const edited = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (edited?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			expect(edited.terrainFeatures?.[0]?.value).toMatchObject({
				crop: planted.crop,
			});
			expect(edited.terrainFeatures?.[3]?.value).not.toHaveProperty("crop");

			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(copied.document);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(moved.document);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"moves and copies wild and fruit trees with their saved state and tapper",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const tapped = {
				$type: "StardewValley.TerrainFeatures.Tree",
				treeType: "1",
				growthStage: 5,
				tapped: true,
			} as const;
			const stump = {
				$type: "StardewValley.TerrainFeatures.Tree",
				treeType: "2",
				growthStage: 5,
				stump: true,
			} as const;
			const fruit = {
				$type: "StardewValley.TerrainFeatures.FruitTree",
				treeId: "632",
				daysUntilMature: 15,
				growthStage: 2,
			} as const;
			const tapper = {
				$type: "StardewValley.Object",
				itemId: "105",
				bigCraftable: true,
				minutesUntilReady: 30,
				heldObject: { $type: "StardewValley.Object", itemId: "725" },
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [{ key: { X: 1, Y: 1 }, value: { ...tapper } }],
				terrainFeatures: [
					{ key: { X: 1, Y: 1 }, value: tapped },
					{ key: { X: 2, Y: 1 }, value: stump },
					{ key: { X: 5, Y: 5 }, value: fruit },
					{
						key: { X: 14, Y: 13 },
						value: { $type: "StardewValley.TerrainFeatures.HoeDirt" },
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const members = readFarmMoveMembers(farm).filter(
				({ kind }) => kind !== "soil",
			);
			const anchor = { x: 1, y: 1 };
			const destination = { x: 10, y: 10 };
			const occupancy = readFarmOccupancy(farm);
			// The tapper cannot be detached by a partial command. At the full
			// destination, bare soil is fine but a nearby fruit tree blocks growth.
			expect(
				previewFarmGroupMove(
					members.slice(0, 1),
					anchor,
					destination,
					occupancy,
				).problem?.message,
			).toContain("must travel with its tree");
			expect(
				previewFarmGroupMove(members, anchor, destination, occupancy).problem
					?.message,
			).toBeUndefined();
			const blocked = previewFarmGroupMove(members, anchor, destination, {
				...occupancy,
				blocked: [
					...occupancy.blocked,
					{
						x: 16,
						y: 14,
						width: 1,
						height: 1,
						label: "Fruit tree",
						terrainKind: "fruit-tree",
					},
				],
			});
			expect([...blocked.blockedTiles]).toEqual(["14,14"]);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			yield* session.execute([
				{
					type: "farm-group-move",
					locationIndex: 0,
					sources: members,
					anchor,
					destination,
				},
			]);
			const moved = yield* session.snapshot;
			const movedFarm = moved.document.SaveGame.locations?.[0];
			if (movedFarm?.$type !== "StardewValley.Farm")
				throw Error("Missing farm");
			expect(movedFarm.terrainFeatures?.slice(0, 3)).toEqual([
				{ key: { X: 10, Y: 10 }, value: tapped },
				{ key: { X: 11, Y: 10 }, value: stump },
				{ key: { X: 14, Y: 14 }, value: fruit },
			]);
			expect(movedFarm.objects?.[0]).toMatchObject({
				key: { X: 10, Y: 10 },
				value: tapper,
			});
			yield* session.execute([
				{
					type: "farm-group-copy",
					locationIndex: 0,
					sources: readFarmMoveMembers(movedFarm).filter(
						({ kind }) => kind !== "soil",
					),
					anchor: destination,
					destination: { x: 20, y: 20 },
				},
			]);
			const copiedFarm = (yield* session.snapshot).document.SaveGame
				.locations?.[0];
			if (copiedFarm?.$type !== "StardewValley.Farm")
				throw Error("Missing farm");
			expect(copiedFarm.terrainFeatures?.slice(4)).toEqual([
				{ key: { X: 20, Y: 20 }, value: tapped },
				{ key: { X: 21, Y: 20 }, value: stump },
				{ key: { X: 24, Y: 24 }, value: fruit },
			]);
			expect(copiedFarm.objects?.[1]).toMatchObject({
				key: { X: 20, Y: 20 },
				value: tapper,
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(moved.document);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"moves and copies grass, bushes and large terrain using full footprints",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const bush = {
				$type: "StardewValley.TerrainFeatures.Bush",
				tilePosition: { X: 3, Y: 1 },
				size: 2,
				tileSheetOffset: 1,
			} as const;
			const log = {
				$type: "StardewValley.TerrainFeatures.ResourceClump",
				tile: { X: 1, Y: 3 },
				width: 2,
				height: 2,
				parentSheetIndex: 602,
				health: 4,
			} as const;
			const giant = {
				$type: "StardewValley.TerrainFeatures.GiantCrop",
				tile: { X: 5, Y: 4 },
				id: "Melon",
				width: 3,
				height: 3,
				health: 2,
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [
					{
						key: { X: 1, Y: 1 },
						value: {
							$type: "StardewValley.TerrainFeatures.Grass",
							grassType: 7,
							numberOfWeeds: 4,
						},
					},
					{
						key: { X: 4, Y: 3 },
						value: { ...bush, tilePosition: { X: 4, Y: 3 }, size: 1 },
					},
					{
						key: { X: 5, Y: 4 },
						value: { $type: "StardewValley.TerrainFeatures.HoeDirt", state: 1 },
					},
				],
				largeTerrainFeatures: [bush],
				resourceClumps: [log, giant],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const anchor = { x: 1, y: 1 };
			const destination = { x: 2, y: 1 };
			const members = readFarmMoveMembers(farm);
			const occupancy = readFarmOccupancy(farm);
			// Moving by one tile reuses the group's own footprints. A blocker on
			// the far edge of a giant crop still invalidates the whole operation.
			expect(
				previewFarmGroupMove(members, anchor, destination, occupancy).problem
					?.message,
			).toBeUndefined();
			const blocked = previewFarmGroupMove(members, anchor, destination, {
				...occupancy,
				blocked: [
					...occupancy.blocked,
					{ x: 8, y: 6, width: 1, height: 1, label: "an object" },
				],
			});
			expect([...blocked.blockedTiles]).toEqual(["8,6"]);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			yield* session.execute([
				{
					type: "farm-group-move",
					locationIndex: 0,
					sources: members,
					anchor,
					destination,
				},
			]);
			const moved = yield* session.snapshot;
			const afterMove = moved.document.SaveGame.locations?.[0];
			if (afterMove?.$type !== "StardewValley.Farm")
				throw Error("Missing farm");
			expect(afterMove.terrainFeatures?.[0]).toEqual({
				key: { X: 2, Y: 1 },
				value: farm.terrainFeatures[0]?.value,
			});
			expect(afterMove.terrainFeatures?.[1]).toMatchObject({
				key: { X: 5, Y: 3 },
				value: { tilePosition: { X: 5, Y: 3 }, size: 1 },
			});
			expect(afterMove.largeTerrainFeatures).toEqual([
				{ ...bush, tilePosition: { X: 4, Y: 1 } },
			]);
			expect(afterMove.resourceClumps).toEqual([
				{ ...log, tile: { X: 2, Y: 3 } },
				{ ...giant, tile: { X: 6, Y: 4 } },
			]);
			yield* session.execute([
				{
					type: "farm-group-copy",
					locationIndex: 0,
					sources: readFarmMoveMembers(afterMove),
					anchor: destination,
					destination: { x: 12, y: 11 },
				},
			]);
			const afterCopy = (yield* session.snapshot).document.SaveGame
				.locations?.[0];
			if (afterCopy?.$type !== "StardewValley.Farm")
				throw Error("Missing farm");
			expect(afterCopy.largeTerrainFeatures?.[1]).toEqual({
				...bush,
				tilePosition: { X: 14, Y: 11 },
			});
			expect(afterCopy.resourceClumps?.[3]).toEqual({
				...giant,
				tile: { X: 16, Y: 14 },
			});
			expect(afterCopy.terrainFeatures?.[5]).toMatchObject({
				key: { X: 16, Y: 14 },
				value: { state: 1 },
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(moved.document);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"copies portable décor, machine subtypes and owned furniture contents",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const chipper = {
				$type: "StardewValley.Objects.WoodChipper",
				itemId: "211",
				bigCraftable: true,
				minutesUntilReady: 60,
				depositedItem: { $type: "StardewValley.Object", itemId: "709" },
				heldObject: { $type: "StardewValley.Object", itemId: "388", stack: 10 },
			} as const;
			const storage = {
				$type: "StardewValley.Objects.StorageFurniture",
				boundingBox: { X: 5 * 64, Y: 64, Width: 2 * 64, Height: 64 },
				defaultBoundingBox: { X: 5 * 64, Y: 64, Width: 2 * 64, Height: 64 },
				tileLocation: { X: 5, Y: 1 },
				heldItems: [
					{ $type: "StardewValley.Object", itemId: "388", stack: 7 } as const,
				],
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{ key: { X: 1, Y: 1 }, value: chipper },
					{ key: { X: 2, Y: 1 }, value: { $type: "StardewValley.Torch" } },
					{
						key: { X: 3, Y: 1 },
						value: {
							$type: "StardewValley.Objects.ColoredObject",
							itemId: "184",
							bigCraftable: true,
							color: { R: 200 },
						},
					},
					{
						key: { X: 4, Y: 1 },
						value: {
							$type: "StardewValley.Objects.Sign",
							itemId: "37",
							displayItem: { $type: "StardewValley.Object", itemId: "24" },
						},
					},
					{
						key: { X: 8, Y: 1 },
						value: { $type: "StardewValley.Objects.Cask", itemId: "163" },
					},
				],
				furniture: [{ ...storage, heldItems: [...storage.heldItems] }],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const members = readFarmMoveMembers(farm);
			const sources = members.filter(({ x }) => x < 8);
			expect(sources.every(({ copyable }) => copyable === true)).toBe(true);
			expect(members.find(({ x }) => x === 8)?.copyable).toBe(false);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			yield* session.execute([
				{
					type: "farm-group-copy",
					locationIndex: 0,
					sources,
					anchor: { x: 1, y: 1 },
					destination: { x: 1, y: 3 },
				},
			]);
			const copied = (yield* session.snapshot).document;
			const saved = parser.parse(exportDocument(copied)).SaveGame
				.locations?.[0];
			if (saved?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			// Save round-trip retains each subtype and its owned state.
			expect(saved.objects?.slice(5)).toMatchObject([
				{ key: { X: 1, Y: 3 }, value: chipper },
				{ key: { X: 2, Y: 3 }, value: { $type: "StardewValley.Torch" } },
				{
					key: { X: 3, Y: 3 },
					value: {
						$type: "StardewValley.Objects.ColoredObject",
						color: { R: 200 },
					},
				},
				{
					key: { X: 4, Y: 3 },
					value: {
						$type: "StardewValley.Objects.Sign",
						displayItem: { itemId: "24" },
					},
				},
			]);
			expect(saved.furniture?.[1]).toMatchObject({
				...storage,
				tileLocation: { X: 5, Y: 3 },
				boundingBox: { ...storage.boundingBox, Y: 3 * 64 },
				defaultBoundingBox: {
					...storage.defaultBoundingBox,
					Y: 3 * 64,
					Location: { X: 5 * 64, Y: 3 * 64 },
				},
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"copies sprinklers, empty pots and jukeboxes under their farm rules",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const sprinkler = {
				$type: "StardewValley.Object",
				itemId: "645",
				heldObject: {
					$type: "StardewValley.Object",
					itemId: "913",
					heldObject: {
						$type: "StardewValley.Objects.Chest",
						specialChestType: "Enricher",
						items: [{ $type: "StardewValley.Object", itemId: "368", stack: 7 }],
					},
				},
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				miniJukeboxCount: 1,
				miniJukeboxTrack: "spring1",
				objects: [
					{
						key: { X: 1, Y: 0 },
						value: {
							...sprinkler,
							heldObject: {
								...sprinkler.heldObject,
								heldObject: {
									...sprinkler.heldObject.heldObject,
									items: [...sprinkler.heldObject.heldObject.items],
								},
							},
						},
					},
					{
						key: { X: 2, Y: 0 },
						value: {
							$type: "StardewValley.Objects.MiniJukebox",
							itemId: "209",
						},
					},
					{
						key: { X: 3, Y: 0 },
						value: {
							$type: "StardewValley.Objects.IndoorPot",
							itemId: "62",
							hoeDirt: { state: 1, fertilizer: "368" },
						},
					},
					{
						key: { X: 4, Y: 0 },
						value: {
							$type: "StardewValley.Objects.IndoorPot",
							itemId: "62",
							hoeDirt: { crop: { seedIndex: "472" } },
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const members = readFarmMoveMembers(farm);
			const sources = members.filter(({ x }) => x < 4);
			expect(sources.every(({ copyable }) => copyable === true)).toBe(true);
			expect(members.find(({ x }) => x === 4)?.copyable).toBe(false);
			const anchor = { x: 1, y: 0 };
			const destination = { x: 1, y: 1 };
			const map = {
				width: 5,
				height: 2,
				placement: new Set([6, 7, 8]),
				buildable: new Set<number>(),
				diggable: new Set<number>(),
				noSprinklers: new Set([6]),
			};
			// A sprinkler-specific restriction must leave the other destinations
			// green, even though the complete operation is still blocked.
			const blocked = previewFarmGroupMove(
				sources,
				anchor,
				destination,
				readFarmOccupancy(farm),
				map,
				"copy",
			);
			expect([...blocked.blockedTiles]).toEqual(["1,1"]);
			expect(blocked.problem?.message).toContain("Sprinklers are blocked");

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			yield* session.execute([
				{
					type: "farm-group-copy",
					locationIndex: 0,
					sources,
					anchor,
					destination,
				},
			]);
			const copied = (yield* session.snapshot).document;
			const saved = parser.parse(exportDocument(copied)).SaveGame
				.locations?.[0];
			if (saved?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			expect(saved.miniJukeboxCount).toBe(2);
			expect(saved.miniJukeboxTrack).toBe("spring1");
			expect(saved.objects?.[4]).toMatchObject({
				key: { X: 1, Y: 1 },
				value: sprinkler,
			});
			expect(saved.objects?.[6]).toMatchObject({
				value: { hoeDirt: { state: 1, fertilizer: "368" } },
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"moves and copies shared chest endpoints without writing team inventory contents",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const shared = [
				{
					key: "JunimoChests",
					value: [
						{ $type: "StardewValley.Object", itemId: "388", stack: 7 } as const,
					],
				},
				{
					key: "shared",
					value: [
						{ $type: "StardewValley.Object", itemId: "390", stack: 2 } as const,
					],
				},
			];
			document.SaveGame.globalInventories = shared;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: { X: 1, Y: 1 },
						value: {
							$type: "StardewValley.Objects.Chest",
							itemId: "256",
							playerChest: true,
							specialChestType: "JunimoChest",
						},
					},
					{
						key: { X: 2, Y: 1 },
						value: {
							$type: "StardewValley.Objects.Chest",
							itemId: "130",
							playerChest: true,
							globalInventoryId: "shared",
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const sources = readFarmMoveMembers(farm);
			expect(
				sources.every(
					(member) => member.copyable === true && member.sharedStorage === true,
				),
			).toBe(true);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			yield* session.execute([
				{
					type: "farm-group-move",
					locationIndex: 0,
					sources,
					anchor: { x: 1, y: 1 },
					destination: { x: 1, y: 2 },
				},
			]);
			const moved = yield* session.snapshot;
			const movedFarm = moved.document.SaveGame.locations?.[0];
			if (movedFarm?.$type !== "StardewValley.Farm")
				throw Error("Missing farm");
			// Copy duplicates the placed records, while the save retains exactly
			// the two original team inventories and their item counts.
			yield* session.execute([
				{
					type: "farm-group-copy",
					locationIndex: 0,
					sources: readFarmMoveMembers(movedFarm),
					anchor: { x: 1, y: 2 },
					destination: { x: 1, y: 3 },
				},
			]);
			const copied = (yield* session.snapshot).document;
			const saved = parser.parse(exportDocument(copied)).SaveGame;
			const savedFarm = saved.locations?.[0];
			if (savedFarm?.$type !== "StardewValley.Farm")
				throw Error("Missing farm");
			expect(saved.globalInventories).toMatchObject(shared);
			expect(savedFarm.objects).toMatchObject([
				{ key: { X: 1, Y: 2 }, value: { specialChestType: "JunimoChest" } },
				{ key: { X: 2, Y: 2 }, value: { globalInventoryId: "shared" } },
				{ key: { X: 1, Y: 3 }, value: { specialChestType: "JunimoChest" } },
				{ key: { X: 2, Y: 3 }, value: { globalInventoryId: "shared" } },
			]);
			yield* session.undo;
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it("moves a shared chest with an attachment but rejects copying it", () => {
	const document = documentFixture();
	document.SaveGame.whichFarm = "0";
	const value = {
		$type: "StardewValley.Objects.Chest",
		itemId: "130",
		playerChest: true,
		globalInventoryId: "shared",
		heldObject: { $type: "StardewValley.Object", itemId: "74", stack: 1 },
	} as const;
	const farm = {
		$type: "StardewValley.Farm",
		name: "Farm",
		objects: [{ key: { X: 30, Y: 20 }, value }],
	} satisfies NonNullable<typeof document.SaveGame.locations>[number];
	document.SaveGame.locations = [farm];
	const sources = readFarmMoveMembers(farm);
	expect(sources).toMatchObject([{ copyable: false, sharedStorage: true }]);
	const transfer = {
		locationIndex: 0,
		sources,
		anchor: { x: 30, y: 20 },
		destination: { x: 30, y: 21 },
	} as const;
	const before = structuredClone(document);
	expect(
		Result.isFailure(
			applyWithFarmRules(document, {
				...transfer,
				type: "farm-group-copy",
			}),
		),
	).toBe(true);
	expect(document).toEqual(before);
	expect(
		Result.isSuccess(
			applyWithFarmRules(document, {
				...transfer,
				type: "farm-group-move",
			}),
		),
	).toBe(true);
	expect(farm.objects).toMatchObject([{ key: { X: 30, Y: 21 }, value }]);
});

it("rejects Copy for wallet-specific chest contents on the farm and inside a coop", () => {
	const document = parser.parse(animalBuildingSaveXml([coopXml()]));
	const locationIndex =
		document.SaveGame.locations?.findIndex(
			(row) => row?.$type === "StardewValley.Farm",
		) ?? -1;
	const farm = document.SaveGame.locations?.[locationIndex];
	if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
	const coop = farm.buildings?.[0];
	if (
		coop?.$type !== "StardewValley.Buildings.Building" ||
		coop.indoors?.$type !== "StardewValley.AnimalHouse"
	)
		throw new Error("Missing coop interior");
	const chest = {
		$type: "StardewValley.Objects.Chest" as const,
		itemId: "130",
		playerChest: true,
		items: [],
	};
	farm.objects = [{ key: { X: 47, Y: 20 }, value: chest }];
	coop.indoors.objects = [{ key: { X: 1, Y: 1 }, value: chest }];
	const sources = [
		{ kind: "object", index: 0, x: 47, y: 20 },
		{ kind: "building", index: 0, x: 40, y: 20 },
	] as const;
	const copyable = () => {
		const members = readFarmMoveMembers(farm);
		return sources.map(
			({ kind, index }) =>
				members.find((member) => member.kind === kind && member.index === index)
					?.copyable,
		);
	};
	expect(copyable()).toEqual([true, true]);
	const wallet = {
		...chest,
		separateWalletItems: [
			{
				key: 1n,
				value: [{ $type: "StardewValley.Object" as const, itemId: "74" }],
			},
		],
	};
	// Exercise the same recursive guard on a placed chest and on an
	// independently owned chest nested in a building interior.
	farm.objects[0] = { key: { X: 47, Y: 20 }, value: wallet };
	coop.indoors.objects[0] = {
		key: { X: 1, Y: 1 },
		value: structuredClone(wallet),
	};
	expect(copyable()).toEqual([false, false]);
	const before = structuredClone(document);
	for (const source of sources) {
		const result = applyWithFarmRules(document, {
			type: "farm-group-copy",
			locationIndex,
			sources: [source],
			anchor: { x: source.x, y: source.y },
			destination: { x: 60, y: 30 },
		});
		expect(Result.isFailure(result) && result.failure.message).toContain(
			"not supported by Copy",
		);
	}
	expect(document).toEqual(before);
});

it("checks grass and tree destination masks for both Move and Copy", () => {
	const members = readFarmMoveMembers({
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{
				key: { X: 0, Y: 0 },
				value: { $type: "StardewValley.TerrainFeatures.Grass" },
			},
			{
				key: { X: 1, Y: 0 },
				value: {
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "1",
					growthStage: 5,
				},
			},
		],
	});
	const grid = new Set([0, 1, 2, 3, 4, 5]);
	const map = {
		width: 3,
		height: 2,
		placement: grid,
		buildable: grid,
		diggable: grid,
		noSprinklers: new Set<number>(),
		noGrass: new Set([3]),
		noTrees: new Set([4]),
	};
	const occupancy = { blocked: [], incomplete: false };
	for (const operation of ["move", "copy"] as const) {
		// The ordinary placement mask allows both cells. Each vegetation mask
		// independently marks its own destination in the transfer overlay.
		const preview = previewFarmGroupMove(
			members,
			{ x: 0, y: 0 },
			{ x: 0, y: 1 },
			occupancy,
			map,
			operation,
		);
		expect([...preview.blockedTiles]).toEqual(["0,1", "1,1"]);
	}
});

it("rejects an oversized furniture footprint without expanding it", () => {
	const farm = {
		$type: "StardewValley.Farm",
		furniture: [
			{
				$type: "StardewValley.Objects.Furniture",
				boundingBox: { X: 0, Y: 0, Width: 64 * 128, Height: 64 },
			},
		],
	} satisfies Parameters<typeof readFarmMoveMembers>[0];
	// Use the same expansion as the map overlay and check both transfer modes.
	const members = readFarmMoveMembers(farm);
	const anchor = { x: 0, y: 0 };
	const destination = { x: 2, y: 2 };
	expect(farmMoveCells(members, anchor, destination)).toHaveLength(1);
	for (const operation of ["move", "copy"] as const)
		expect(
			previewFarmGroupMove(
				members,
				anchor,
				destination,
				{ blocked: [], incomplete: false },
				undefined,
				operation,
			).problem?.message,
		).toContain("must fit on the farm");
});

it("keeps a stationary fruit sapling clear of new transfer destinations", () => {
	const farm = {
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{
				key: { X: 1, Y: 1 },
				value: {
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "632",
					daysUntilMature: 0,
				},
			},
			{
				key: { X: 6, Y: 6 },
				value: {
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "632",
					daysUntilMature: 15,
				},
			},
		],
		objects: [
			{
				key: { X: 1, Y: 1 },
				value: {
					$type: "StardewValley.Object",
					itemId: "12",
					bigCraftable: true,
				},
			},
		],
	} satisfies Parameters<typeof readFarmOccupancy>[0];
	const members = readFarmMoveMembers(farm);
	const occupancy = readFarmOccupancy(farm);
	const anchor = { x: 1, y: 1 };
	// The mature tree needs two tiles of separation, and the sapling
	// cannot acquire a new solid obstruction in its immediate ring.
	for (const operation of ["move", "copy"] as const) {
		const fruit = members.filter(({ fruitTree }) => fruitTree === "mature");
		expect(
			previewFarmGroupMove(
				fruit,
				anchor,
				{ x: 8, y: 6 },
				occupancy,
				undefined,
				operation,
			).problem?.message,
		).toContain("too close");
		expect(
			previewFarmGroupMove(
				fruit,
				anchor,
				{ x: 9, y: 6 },
				occupancy,
				undefined,
				operation,
			).problem?.message,
		).toBeUndefined();
	}
	const object = members.filter(({ kind }) => kind === "object");
	expect(
		previewFarmGroupMove(object, anchor, { x: 7, y: 7 }, occupancy).problem
			?.message,
	).toContain("needs clear ground");
});

it("applies mature wild-tree spacing to records that stay after a transfer", () => {
	const tree = {
		$type: "StardewValley.TerrainFeatures.Tree",
		treeType: "1",
		growthStage: 5,
	} as const;
	const farm = {
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{ key: { X: 2, Y: 2 }, value: tree },
			{ key: { X: 6, Y: 6 }, value: tree },
		],
	} satisfies Parameters<typeof readFarmOccupancy>[0];
	const members = readFarmMoveMembers(farm).filter(({ x }) => x === 2);
	const occupancy = readFarmOccupancy(farm);
	const anchor = { x: 2, y: 2 };
	for (const operation of ["move", "copy"] as const)
		expect(
			previewFarmGroupMove(
				members,
				anchor,
				{ x: 5, y: 5 },
				occupancy,
				undefined,
				operation,
			).problem?.message,
		).toContain("mature wild tree");
	// The old trunk is gone during Move and still present during Copy.
	expect(
		previewFarmGroupMove(members, anchor, { x: 3, y: 2 }, occupancy).problem
			?.message,
	).toBeUndefined();
	expect(
		previewFarmGroupMove(
			members,
			anchor,
			{ x: 3, y: 2 },
			occupancy,
			undefined,
			"copy",
		).problem?.message,
	).toContain("mature wild tree");
});
