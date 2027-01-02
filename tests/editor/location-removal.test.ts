import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import { readLocations } from "../../src/lib/editor/locations/inspection.ts";
import type { SavedObject } from "../../src/lib/editor/locations/placement.ts";
import {
	countSharedChestEndpoints,
	describeObjectDiscard,
	planFarmRemoval,
	readRemovalTargets,
} from "../../src/lib/editor/locations/removal.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history.ts";
import { discoverPlacedChests } from "../../src/lib/editor/storage/chest-storage.ts";
import { makeFarmHistory } from "../helpers/farm-history.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";

it.effect(
	"clears only matching full footprints and keeps reindexed chest handles through Undo",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const chest = {
				$type: "StardewValley.Objects.Chest",
				name: "Chest",
				items: [{ $type: "StardewValley.Object", itemId: "388", stack: 7 }],
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: { X: 2, Y: 3 },
						value: {
							$type: "StardewValley.Object",
							name: "Stone",
							category: -999,
						},
					},
					{
						key: { X: 3, Y: 3 },
						value: {
							...chest,
							items: chest.items.map((item) => ({ ...item })),
						},
					},
				],
				terrainFeatures: [
					{
						key: { X: 2, Y: 4 },
						value: { $type: "StardewValley.TerrainFeatures.Grass" },
					},
					{
						key: { X: 3, Y: 4 },
						value: {
							$type: "StardewValley.TerrainFeatures.Tree",
							treeType: "1",
							tapped: true,
						},
					},
					{
						key: { X: 4, Y: 4 },
						value: {
							$type: "StardewValley.TerrainFeatures.Tree",
							treeType: "1",
						},
					},
				],
				resourceClumps: [
					{
						$type: "StardewValley.TerrainFeatures.ResourceClump",
						parentSheetIndex: 602,
						tile: { X: 4, Y: 4 },
						width: 2,
						height: 2,
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const originalOwner = "chest:locations.0.objects.1";
			const reindexedOwner = "chest:locations.0.objects.0";
			// The clump crosses the selection edge. Grass and the tapped tree stay
			// even though their anchor tiles are also inside the selected rectangle.
			yield* session.execute([
				{
					type: "farm-obstacles-remove",
					locationIndex: 0,
					scope: { left: 2, top: 3, right: 4, bottom: 5 },
					groups: ["debris", "trees"],
				},
			]);
			const after = yield* session.snapshot;
			expect(after.document.SaveGame.locations?.[0]).toEqual({
				...farm,
				objects: farm.objects.slice(1),
				terrainFeatures: farm.terrainFeatures.slice(0, 2),
			});
			expect(before.identities[originalOwner]).toHaveLength(36);
			expect(after.identities[reindexedOwner]).toEqual(
				before.identities[originalOwner],
			);
			expect(after.identities[originalOwner]).toBeUndefined();

			yield* session.undo;
			const undone = yield* session.snapshot;
			expect(undone.document).toEqual(before.document);
			expect(undone.identities).toEqual(before.identities);
		}),
);

it.effect(
	"removes flooring under a chest without touching the chest or adjacent paths",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const tile = { X: 2, Y: 3 };
			const floor = {
				$type: "StardewValley.TerrainFeatures.Flooring",
				whichFloor: "8",
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: tile,
						value: {
							$type: "StardewValley.Objects.Chest",
							name: "Chest",
							items: [],
						},
					},
				],
				terrainFeatures: [
					{ key: tile, value: floor },
					{ key: { X: 3, Y: 3 }, value: { ...floor, whichFloor: "9" } },
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;

			// The path and chest share a coordinate but live in separate dictionaries.
			yield* session.execute([
				{
					type: "farm-obstacles-remove",
					locationIndex: 0,
					scope: { left: 2, right: 3, top: 3, bottom: 3 },
					groups: ["flooring"],
					materials: ["8"],
				},
			]);
			const after = yield* session.snapshot;
			expect(after.document.SaveGame.locations?.[0]).toEqual({
				...farm,
				terrainFeatures: farm.terrainFeatures.slice(1),
			});
			expect(after.identities).toEqual(before.identities);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"discards owned state only after confirmation and preserves flooring and custom objects",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const machine = {
				$type: "StardewValley.Object",
				name: "Keg",
				itemId: "12",
				bigCraftable: true,
			} as const;
			const fence = {
				$type: "StardewValley.Fence",
				name: "Wood Fence",
				itemId: "322",
			} as const;
			const values: SavedObject[] = [
				fence,
				{
					...machine,
					lastInputItem: { $type: "StardewValley.Object", itemId: "24" },
				},
				{ ...fence, heldObject: { $type: "StardewValley.Torch" } },
				{ ...machine, minutesUntilReady: 60 },
				{ ...machine, readyForHarvest: true },
				{
					$type: "StardewValley.Objects.Chest",
					itemId: "130",
					playerChest: true,
					items: [null, { $type: "StardewValley.Object", itemId: "388" }],
				},
				{
					$type: "StardewValley.Objects.Sign",
					itemId: "37",
					bigCraftable: true,
					displayItem: { $type: "StardewValley.Object", itemId: "388" },
				},
				{ ...machine, modData: [{ key: "mod/custom", value: "1" }] },
				machine,
			];
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: values.map((value, X) => ({ key: { X, Y: 0 }, value })),
				terrainFeatures: [
					{
						key: { X: 1, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.Flooring",
							whichFloor: "8",
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			// Only the preview includes the protected objects. The final machine
			// falls outside the selection and does not participate in either plan.
			const scope = { left: 0, top: 0, right: 7, bottom: 0 };
			const candidates = readRemovalTargets(farm);
			expect(
				planFarmRemoval(
					candidates,
					scope,
					["objects"],
					undefined,
					true,
				).flatMap(({ blockedReason }) =>
					blockedReason === undefined ? [] : [blockedReason.message],
				),
			).toEqual(["Keg: Contains custom data."]);
			expect(
				planFarmRemoval(candidates, scope, ["objects"]).map(
					({ index }) => index,
				),
			).toEqual([0, 1, 2, 3, 4, 5, 6]);
			expect(
				describeObjectDiscard(planFarmRemoval(candidates, scope, ["objects"])),
			).toBe(
				"This will discard 1 attachment, 2 machine batches, 1 chest slot, 1 sign display.",
			);
			expect(
				describeObjectDiscard([{ discard: { "machine batches": 1 } }]),
			).toBe("This will discard 1 machine batch.");

			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-obstacles-remove",
				locationIndex: 0,
				scope,
				groups: ["objects"],
			} as const;
			yield* session.execute([command]).pipe(Effect.flip);
			expect(yield* session.snapshot).toEqual(before);
			yield* session.execute([{ ...command, discardConfirmed: true }]);
			const after = (yield* session.snapshot).document.SaveGame.locations?.[0];
			expect(after?.objects).toEqual(farm.objects.slice(7));
			expect(after?.terrainFeatures).toEqual(farm.terrainFeatures);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"preserves team storage when the last placed endpoint is removed",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const chest = {
				$type: "StardewValley.Objects.Chest",
				itemId: "256",
				playerChest: true,
				specialChestType: "JunimoChest",
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [0, 1].map((X) => ({ key: { X, Y: 0 }, value: { ...chest } })),
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			document.SaveGame.globalInventories = [
				{
					key: "JunimoChests",
					value: [{ $type: "StardewValley.Object", itemId: "388", stack: 7 }],
				},
			];

			const session = yield* makeHistorySession(document);
			const command = {
				type: "farm-obstacles-remove",
				locationIndex: 0,
				groups: ["objects"],
				scope: { left: 0, top: 0, right: 0, bottom: 0 },
			} as const;
			const targets = readRemovalTargets(farm);
			const endpoints = countSharedChestEndpoints(document);
			// Confirmation depends on the total endpoints removed by the batch.
			expect(describeObjectDiscard(targets.slice(0, 1), endpoints)).toBe("");
			expect(describeObjectDiscard(targets, endpoints)).toContain(
				"last placed access",
			);
			yield* session.execute([command]);
			const beforeLast = yield* session.snapshot;
			const last = {
				...command,
				scope: { ...command.scope, left: 1, right: 1 },
			};
			yield* session.execute([last]).pipe(Effect.flip);
			yield* session.execute([{ ...last, discardConfirmed: true }]);
			const saved = (yield* session.snapshot).document.SaveGame;
			expect(saved.locations?.[0]?.objects).toEqual([]);
			expect(saved.globalInventories).toEqual(
				document.SaveGame.globalInventories,
			);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(beforeLast.document);
		}),
);

it.effect(
	"removes complete furniture footprints and confirms owned contents",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const held = {
				$type: "StardewValley.Object",
				itemId: "388",
				stack: 7,
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				furniture: [
					{
						$type: "StardewValley.Objects.Furniture",
						boundingBox: { X: 0, Y: 0, Width: 64, Height: 64 },
					},
					{
						$type: "StardewValley.Objects.StorageFurniture",
						boundingBox: { X: 64, Y: 0, Width: 128, Height: 64 },
						heldItems: [held],
						heldObject: held,
					},
					{
						$type: "StardewValley.Objects.BedFurniture",
						boundingBox: { X: 192, Y: 0, Width: 64, Height: 64 },
					},
					{
						$type: "StardewValley.Objects.Furniture",
						boundingBox: { X: 256, Y: 0, Width: 64, Height: 64 },
						modData: [{ key: "mod/linked", value: "1" }],
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const targets = readRemovalTargets(farm);
			const scope = { left: 0, top: 0, right: 4, bottom: 0 };
			const groups = ["objects"] as const;
			// Selection needs both tiles of the storage fixture, and even a
			// confirmed batch must leave the bed and custom furniture in place.
			expect(
				planFarmRemoval(targets, { ...scope, right: 1 }, groups).map(
					({ index }) => index,
				),
			).toEqual([0]);
			expect(
				describeObjectDiscard(planFarmRemoval(targets, scope, groups)),
			).toBe("This will discard 1 furniture display, 1 stored furniture item.");

			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-obstacles-remove",
				locationIndex: 0,
				scope,
				groups,
			} as const;
			yield* session.execute([command]).pipe(Effect.flip);
			expect(yield* session.snapshot).toEqual(before);
			yield* session.execute([{ ...command, discardConfirmed: true }]);
			const saved = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (saved?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(saved.furniture).toEqual(farm.furniture.slice(2));
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"opens sprinkler storage, preserves it on replacement and confirms its loss",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const fertilizer = {
				$type: "StardewValley.Object",
				itemId: "368",
				category: -19,
				stack: 7,
			} as const;
			const sprinkler = {
				$type: "StardewValley.Object",
				itemId: "599",
				heldObject: {
					$type: "StardewValley.Object",
					itemId: "913",
					heldObject: {
						$type: "StardewValley.Objects.Chest",
						specialChestType: "Enricher",
						items: [fertilizer],
					},
				},
			} satisfies SavedObject;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: { X: 0, Y: 0 },
						value: {
							$type: "StardewValley.Object",
							itemId: "12",
							bigCraftable: true,
						},
					},
					{ key: { X: 1, Y: 0 }, value: sprinkler },
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const owner = "chest:locations.0.objects.1.heldObject.heldObject";
			expect(
				readLocations(document, testItemMetadata)[0]?.objects[1]?.chestOwnerId,
			).toBe(owner);
			expect(discoverPlacedChests(document, owner)[0]).toMatchObject({
				capacity: 1,
				supported: true,
				slots: [fertilizer],
			});

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			yield* session.execute([
				{ type: "item-remove", ownerId: owner, slot: 0 },
			]);

			yield* session
				.execute([
					{
						type: "item-place",
						ownerId: owner,
						slot: 0,
						item: {
							$type: "StardewValley.Object",
							itemId: "388",
							category: -16,
						},
					},
				])
				.pipe(Effect.flip);
			yield* session.undo;
			yield* session.execute([
				{
					type: "farm-objects-place",
					locationIndex: 0,
					itemId: "645",
					replaceItemId: "599",
					tiles: [{ x: 1, y: 0 }],
				},
			]);
			const replaced = yield* session.snapshot;
			expect(discoverPlacedChests(replaced.document, owner)[0]?.slots).toEqual([
				fertilizer,
			]);
			expect(replaced.identities[owner]).toEqual(before.identities[owner]);

			const scope = { left: 1, right: 1, top: 0, bottom: 0 };
			expect(
				describeObjectDiscard(
					planFarmRemoval(readRemovalTargets(farm), scope, ["objects"]),
				),
			).toBe("This will discard 1 Enricher, 7 units of fertilizer.");
			const remove = {
				type: "farm-obstacles-remove",
				locationIndex: 0,
				scope,
				groups: ["objects"],
			} as const;
			yield* session.execute([remove]).pipe(Effect.flip);
			yield* session.execute([{ ...remove, discardConfirmed: true }]);
			expect(
				discoverPlacedChests((yield* session.snapshot).document, owner),
			).toEqual([]);
			yield* session.undo;
			expect((yield* session.snapshot).identities[owner]).toEqual(
				before.identities[owner],
			);
		}),
);

it.effect(
	"removes outdoor fruit trees, saved bushes and giant crops with their established footprint rules",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [
					{
						key: { X: 0, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.FruitTree",
							treeId: "633",
							fruit: [
								{ $type: "StardewValley.Object", itemId: "613", stack: 2 },
							],
						},
					},
					{
						key: { X: 4, Y: 1 },
						value: { $type: "StardewValley.TerrainFeatures.HoeDirt", state: 0 },
					},
				],
				largeTerrainFeatures: [
					{
						$type: "StardewValley.TerrainFeatures.Bush",
						size: 1,
						tilePosition: { X: 1, Y: 0 },
					},
					{
						$type: "StardewValley.TerrainFeatures.Bush",
						size: 1,
						tilePosition: { X: 1, Y: 1 },
						townBush: true,
					},
				],
				resourceClumps: [
					{
						$type: "StardewValley.TerrainFeatures.GiantCrop",
						id: "Pumpkin",
						width: 3,
						height: 3,
						tile: { X: 3, Y: 0 },
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const groups = ["fruit-trees", "bushes", "giant-crops"] as const;
			const scope = { left: 0, top: 0, right: 5, bottom: 2 };
			const targets = readRemovalTargets(farm);
			// Clipping a bush or crop keeps it intact. Only the fruit tree is in this strip.
			expect(
				planFarmRemoval(targets, { ...scope, bottom: 0, right: 1 }, groups).map(
					({ group }) => group,
				),
			).toEqual(["fruit-trees"]);
			expect(
				describeObjectDiscard(planFarmRemoval(targets, scope, groups)),
			).toBe("This will discard 2 pieces of fruit.");

			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const remove = {
				type: "farm-obstacles-remove",
				locationIndex: 0,
				scope,
				groups,
			} as const;
			yield* session.execute([remove]).pipe(Effect.flip);
			expect(yield* session.snapshot).toEqual(before);
			yield* session.execute([{ ...remove, discardConfirmed: true }]);
			const after = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (after?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(after.terrainFeatures).toEqual(farm.terrainFeatures.slice(1));
			expect(after.largeTerrainFeatures).toEqual(
				farm.largeTerrainFeatures.slice(1),
			);
			expect(after.resourceClumps).toEqual([]);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"reclaims vanilla boulders and logs from either save collection",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const boulder = {
				$type: "StardewValley.TerrainFeatures.ResourceClump",
				parentSheetIndex: 672,
				width: 2,
				height: 2,
			} as const;
			const custom = {
				...boulder,
				tile: { X: 5, Y: 0 },
				textureName: "Custom/Rock",
			};
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [{ key: { X: 0, Y: 0 }, value: boulder }],
				resourceClumps: [
					{ ...boulder, parentSheetIndex: 602, tile: { X: 3, Y: 0 } },
					custom,
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			// Picking the lower-right tile still targets the whole boulder.
			expect(
				planFarmRemoval(
					readRemovalTargets(farm),
					{ left: 1, top: 1, right: 1, bottom: 1 },
					["debris"],
				),
			).toMatchObject([{ collection: "terrainFeatures", index: 0 }]);

			const session = yield* makeHistorySession(document);
			// Include both full vanilla footprints; the custom-textured clump stays.
			yield* session.execute([
				{
					type: "farm-obstacles-remove",
					locationIndex: 0,
					scope: { left: 0, top: 0, right: 6, bottom: 1 },
					groups: ["debris"],
				},
			]);
			expect(
				(yield* session.snapshot).document.SaveGame.locations?.[0],
			).toEqual({
				...farm,
				terrainFeatures: [],
				resourceClumps: [custom],
			});
		}),
);

it.effect(
	"protects wallet-specific chest contents on replacement and removal",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const chest = {
				$type: "StardewValley.Objects.Chest",
				itemId: "130",
				playerChest: true,
				items: [],
				separateWalletItems: [
					{ key: 1n, value: [{ $type: "StardewValley.Object", itemId: "74" }] },
				],
			} satisfies SavedObject;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [{ key: { X: 1, Y: 1 }, value: chest }],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const scope = { left: 1, right: 1, top: 1, bottom: 1 };
			const targets = readRemovalTargets(farm);
			expect(targets[0]?.blockedReason?.message).toContain("separate-wallet");
			expect(planFarmRemoval(targets, scope, ["objects"])).toEqual([]);
			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			// Explicit confirmation still cannot authorize dropping a hidden wallet.
			yield* session
				.execute([
					{
						type: "farm-obstacles-remove",
						locationIndex: 0,
						scope,
						groups: ["objects"],
						discardConfirmed: true,
					},
				])
				.pipe(Effect.flip);
			yield* session
				.execute([
					{
						type: "farm-objects-place",
						locationIndex: 0,
						itemId: "BigChest",
						replaceItemId: "130",
						tiles: [{ x: 1, y: 1 }],
						discardConfirmed: true,
					},
				])
				.pipe(Effect.flip);
			expect(yield* session.snapshot).toEqual(before);
		}),
);
