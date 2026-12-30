import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import type { LocationProblem } from "$lib/editor/locations/problems.ts";

import { farmSeedsResource } from "../../src/lib/editor/locations/farm-seeds.ts";
import { readFarmOccupancy } from "../../src/lib/editor/locations/placement.ts";
import {
	farmPlantingSeason,
	farmSeedsForSeason,
	planFarmSoilEdit,
} from "../../src/lib/editor/locations/soil.ts";
import { readFarmTerrain } from "../../src/lib/editor/locations/terrain.ts";
import { makeFarmHistory } from "../helpers/farm-history.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";

it.effect(
	"tills only clear diggable ground, waters saved soil and protects planted or special soil from untilling",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [
					{
						key: { X: 1, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.Tree",
							growthStage: 0,
						},
					},
					{
						key: { X: 2, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.HoeDirt",
							crop: {},
							fertilizer: "(O)368",
						},
					},
					{
						key: { X: 3, Y: 0 },
						value: { $type: "StardewValley.TerrainFeatures.HoeDirt", state: 2 },
					},
					{
						key: { X: 4, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.HoeDirt",
							fertilizer: "369",
						},
					},
					{
						key: { X: 5, Y: 0 },
						value: {
							$type: "StardewValley.TerrainFeatures.Flooring",
							whichFloor: "8",
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			// Tile 6 is clear but lacks Diggable. A tree seed and flooring occupy
			// tiles marked Diggable, so neither can be disturbed by tilling.
			const map = {
				width: 7,
				height: 1,
				diggable: new Set([0, 1, 2, 3, 4, 5]),
			};
			const plan = (
				location: Parameters<typeof readFarmTerrain>[0],
				action: "till" | "water" | "untill",
			) =>
				planFarmSoilEdit(
					map,
					readFarmOccupancy(location),
					readFarmTerrain(location),
					{ left: 0, top: 0, right: 6, bottom: 0 },
					action,
				);
			const till = plan(farm, "till");
			expect(till.tiles).toEqual([{ x: 0, y: 0 }]);
			expect(skippedCount(till, "occupiedGround")).toBe(2);
			expect(skippedCount(till, "notTillable")).toBe(1);

			const session = yield* makeFarmHistory(document);
			const original = yield* session.snapshot;
			const edit = { type: "farm-soil-edit", locationIndex: 0 } as const;
			yield* session.execute([{ ...edit, action: "till", tiles: till.tiles }]);
			const tilled = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (tilled?.$type !== "StardewValley.Farm") throw Error("Missing farm");

			const water = plan(tilled, "water");
			expect(water.tiles.map(({ x }) => x)).toEqual([0, 2, 4]);
			yield* session.execute([
				{ ...edit, action: "water", tiles: water.tiles },
			]);
			const watered = yield* session.snapshot;
			const reloaded = parser.parse(exportDocument(watered.document)).SaveGame
				.locations?.[0];
			if (reloaded?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			expect(reloaded.terrainFeatures?.[1]?.value).toMatchObject({
				state: 1,
				crop: {},
				fertilizer: "(O)368",
			});
			expect(skippedCount(plan(reloaded, "water"), "watered")).toBe(3);

			// Recheck the full batch at Apply. A protected tile must leave even
			// the eligible tile untouched on failure.
			const untill = plan(reloaded, "untill");
			expect(untill.tiles).toEqual([{ x: 0, y: 0 }]);
			expect(skippedCount(untill, "planted")).toBe(1);
			expect(skippedCount(untill, "customSoil")).toBe(1);
			expect(skippedCount(untill, "fertilized")).toBe(1);
			yield* session
				.execute([
					{
						...edit,
						action: "untill",
						tiles: [...untill.tiles, { x: 2, y: 0 }],
					},
				])
				.pipe(Effect.flip);
			expect((yield* session.snapshot).document).toEqual(watered.document);

			yield* session.execute([
				{ ...edit, action: "untill", tiles: untill.tiles },
			]);
			const after = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (after?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			expect(after.terrainFeatures?.map(({ key }) => key.X)).toEqual([
				1, 2, 3, 4, 5,
			]);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(watered.document);
			yield* session.undo;
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(original.document);
		}),
);

it.effect(
	"plants eligible seasonal seeds as fresh crops without changing soil moisture or fertilizer",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			document.SaveGame.currentSeason = "1";
			document.SaveGame.player.professions = [5];
			const dirt = { $type: "StardewValley.TerrainFeatures.HoeDirt" } as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [
					{
						key: { X: 0, Y: 0 },
						value: { ...dirt, state: 1, fertilizer: "466" },
					},
					{
						key: { X: 1, Y: 0 },
						value: { ...dirt, crop: { seedIndex: "481" } },
					},
					{ key: { X: 2, Y: 0 }, value: dirt },
					{ key: { X: 3, Y: 0 }, value: { ...dirt, state: 2 } },
					{ key: { X: 4, Y: 0 }, value: { ...dirt, state: 0 } },
				],
				objects: [
					{
						key: { X: 2, Y: 0 },
						value: { $type: "StardewValley.Object", itemId: "13" },
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			// Plant reads existing soil, including soil on a tile with no static
			// Diggable flag. The machine and other saved soil states block it.
			const season = farmPlantingSeason(document.SaveGame.currentSeason);
			const catalog = yield* farmSeedsResource.load;
			const plan = (seedId: string) =>
				planFarmSoilEdit(
					{ width: 6, height: 1, diggable: new Set<number>() },
					readFarmOccupancy(farm),
					readFarmTerrain(farm),
					{ left: 0, top: 0, right: 5, bottom: 0 },
					"plant",
					{ seed: catalog.choices.find(({ id }) => id === seedId), season },
				);
			const preview = plan("479");
			expect(preview.tiles).toEqual([
				{ x: 0, y: 0 },
				{ x: 4, y: 0 },
			]);
			expect(skippedCount(preview, "occupiedGround")).toBe(1);
			expect(skippedCount(preview, "planted")).toBe(1);
			expect(skippedCount(preview, "customSoil")).toBe(1);
			expect(skippedCount(preview, "noSoil")).toBe(1);
			expect(skippedCount(plan("490"), "outOfSeason")).toBe(6);
			expect(plan("487").tiles).toEqual(preview.tiles);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-soil-edit",
				locationIndex: 0,
				action: "plant",
				seedId: "479",
				tiles: preview.tiles,
			} as const;

			// The command repeats selection and season validation atomically.
			yield* session.execute([{ ...command, seedId: "490" }]).pipe(Effect.flip);
			yield* session
				.execute([
					{
						...command,
						tiles: [...preview.tiles, { x: 2, y: 0 }],
					},
				])
				.pipe(Effect.flip);
			expect((yield* session.snapshot).document).toEqual(before.document);

			yield* session.execute([command]);
			const planted = (yield* session.snapshot).document;
			const reloaded = parser.parse(exportDocument(planted)).SaveGame
				.locations?.[0];
			if (reloaded?.$type !== "StardewValley.Farm") throw Error("Missing farm");

			// Deluxe phases aren't shared with unfertilized soil. Both profiles
			// include the host Agriculturist bonus and keep the maturity sentinel.
			expect(reloaded.terrainFeatures?.[0]?.value).toMatchObject({
				state: 1,
				fertilizer: "466",
				crop: {
					seedIndex: "479",
					indexOfHarvest: "254",
					rowInSpriteSheet: 7,
					phaseDays: [1, 0, 2, 2, 2, 99999],
					currentPhase: 0,
					dayOfCurrentPhase: 0,
				},
			});
			expect(reloaded.terrainFeatures?.[1]?.value).toMatchObject({
				crop: { seedIndex: "481" },
			});
			expect(reloaded.terrainFeatures?.[4]?.value).toMatchObject({
				state: 0,
				crop: { phaseDays: [1, 1, 2, 3, 3, 99999] },
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"round-trips trellises, paddy crops, seasonal forage and mixed flowers",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			document.SaveGame.currentSeason = "spring";
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [0, 1, 2, 3, 6, 7].map((X) => ({
					key: { X, Y: 0 },
					value: { $type: "StardewValley.TerrainFeatures.HoeDirt" } as const,
				})),
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			const season = farmPlantingSeason(document.SaveGame.currentSeason);
			const catalog = yield* farmSeedsResource.load;
			const seedIds = farmSeedsForSeason(catalog.choices, season).map(
				({ id }) => id,
			);
			expect(seedIds).toContain("770");
			expect(seedIds).not.toContain("802");
			expect(
				farmSeedsForSeason(catalog.choices, farmPlantingSeason("winter")).map(
					({ id }) => id,
				),
			).toEqual(
				expect.arrayContaining(["498", "885", "890", "PowdermelonSeeds"]),
			);

			// Water within three tiles irrigates a rice shoot. The shoot four
			// tiles away retains its original soil moisture.
			const rice = planFarmSoilEdit(
				{
					width: 8,
					height: 1,
					diggable: new Set<number>(),
					water: new Set([4]),
				},
				readFarmOccupancy(farm),
				readFarmTerrain(farm),
				{ left: 0, top: 0, right: 2, bottom: 0 },
				"plant",
				{ seed: catalog.choices.find(({ id }) => id === "273"), season },
			);
			expect(rice.tiles).toEqual([
				{ x: 0, y: 0 },
				{ x: 1, y: 0, paddyWater: true },
				{ x: 2, y: 0, paddyWater: true },
			]);

			const session = yield* makeFarmHistory(document, { water: new Set([4]) });
			const plant = {
				type: "farm-soil-edit",
				locationIndex: 0,
				action: "plant",
			} as const;
			yield* session
				.execute([{ ...plant, seedId: "802", tiles: [{ x: 0, y: 0 }] }])
				.pipe(Effect.flip);
			yield* session.execute([
				{ ...plant, seedId: "273", tiles: rice.tiles.slice(0, 2) },
				{ ...plant, seedId: "473", tiles: [{ x: 2, y: 0 }] },
				{ ...plant, seedId: "495", tiles: [{ x: 3, y: 0 }] },
				{ ...plant, seedId: "MixedFlowerSeeds", tiles: [{ x: 6, y: 0 }] },
				{ ...plant, seedId: "770", tiles: [{ x: 7, y: 0 }] },
			]);

			const reloaded = parser.parse(
				exportDocument((yield* session.snapshot).document),
			).SaveGame.locations?.[0];
			if (reloaded?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			const soil = reloaded.terrainFeatures?.map(({ value }) => value);
			expect(soil?.[0]).toMatchObject({
				crop: { seedIndex: "273", phaseDays: [1, 2, 2, 3, 99999] },
			});
			expect(soil?.[1]).toMatchObject({
				state: 1,
				crop: { seedIndex: "273", phaseDays: [1, 1, 1, 3, 99999] },
			});
			expect(soil?.[2]).toMatchObject({
				crop: { seedIndex: "473", raisedSeeds: true },
			});
			expect(soil?.[3]).toMatchObject({
				crop: { whichForageCrop: "495", rowInSpriteSheet: 23 },
			});
			expect(soil?.[4]).toMatchObject({
				crop: { programColored: true, tintColor: { A: 255 } },
			});
			const mixed = soil?.[5];
			if (mixed?.$type !== "StardewValley.TerrainFeatures.HoeDirt")
				throw Error("Missing soil");
			expect(["472", "474", "475"]).toContain(mixed.crop?.seedIndex);
		}),
);

it.effect(
	"removes crops without disturbing soil and rejects protected tiles atomically",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const soil = {
				$type: "StardewValley.TerrainFeatures.HoeDirt",
				state: 1,
				fertilizer: "(O)368",
				crop: { seedIndex: "472", currentPhase: 2 },
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [
					{ key: { X: 0, Y: 0 }, value: { ...soil } },
					{ key: { X: 1, Y: 0 }, value: { ...soil, state: 2 } },
					{
						key: { X: 2, Y: 0 },
						value: {
							...soil,
							crop: { modData: [{ key: "test/crop", value: "custom" }] },
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			// The same eligibility rule drives the preview and the queued edit.
			const preview = planFarmSoilEdit(
				{ width: 3, height: 1, diggable: new Set<number>() },
				readFarmOccupancy(farm),
				readFarmTerrain(farm),
				{ left: 0, top: 0, right: 2, bottom: 0 },
				"remove-crops",
			);
			expect(preview.tiles).toEqual([{ x: 0, y: 0 }]);
			expect(
				Array.from(preview.skipped, ([reason, count]) => [
					reason.message,
					count,
				]),
			).toEqual([
				["Special or custom soil", 1],
				["Custom crop", 1],
			]);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-soil-edit",
				locationIndex: 0,
				action: "remove-crops",
			} as const;
			yield* session
				.execute([{ ...command, tiles: [...preview.tiles, { x: 2, y: 0 }] }])
				.pipe(Effect.flip);
			expect((yield* session.snapshot).document).toEqual(before.document);

			yield* session.execute([{ ...command, tiles: preview.tiles }]);
			const after = (yield* session.snapshot).document;
			const saved = parser.parse(exportDocument(after)).SaveGame.locations?.[0];
			if (saved?.$type !== "StardewValley.Farm") throw Error("Missing farm");
			const terrain = readFarmTerrain(saved);
			expect(terrain.map(({ planted }) => planted)).toEqual([
				false,
				true,
				true,
			]);
			expect(saved.terrainFeatures?.[0]?.value).toMatchObject({
				state: 1,
				fertilizer: "(O)368",
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"plants grass and wild tree seeds separately from placing spaced mature trees",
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
							$type: "StardewValley.TerrainFeatures.Tree",
							treeType: "1",
							growthStage: 5,
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const scope = { left: 0, top: 0, right: 6, bottom: 0 };
			const map = {
				width: 7,
				height: 1,
				diggable: new Set<number>(),
				placement: new Set([0, 1, 2, 3, 4, 5, 6]),
				noTrees: new Set([4]),
				noGrass: new Set([5]),
			};
			const occupancy = readFarmOccupancy(farm);
			const planting = { season: undefined, vegetationId: "2" };
			const trees = planFarmSoilEdit(
				map,
				occupancy,
				[],
				scope,
				"place-tree",
				planting,
			);
			const seeds = planFarmSoilEdit(
				map,
				occupancy,
				[],
				scope,
				"plant-tree-seed",
				planting,
			);
			const grass = planFarmSoilEdit(map, occupancy, [], scope, "plant-grass", {
				...planting,
				vegetationId: "7",
			});
			// Mature spacing includes trees accepted by this preview. Seeds can
			// sit nearby and let the game decide whether they grow.
			expect(trees.tiles.map(({ x }) => x)).toEqual([2, 5]);
			expect(seeds.tiles.map(({ x }) => x)).toEqual([1, 2, 3, 5, 6]);
			expect(grass.tiles.map(({ x }) => x)).toEqual([1, 2, 3, 4, 6]);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = { type: "farm-soil-edit", locationIndex: 0 } as const;
			yield* session
				.execute([
					{
						...command,
						action: "place-tree",
						vegetationId: "2",
						tiles: [
							{ x: 2, y: 0 },
							{ x: 3, y: 0 },
						],
					},
				])
				.pipe(Effect.flip);
			expect(yield* session.snapshot).toEqual(before);

			yield* session.execute([
				{
					...command,
					action: "place-tree",
					vegetationId: "2",
					tiles: trees.tiles,
				},
				{
					...command,
					action: "plant-tree-seed",
					vegetationId: "7",
					tiles: [{ x: 1, y: 0 }],
				},
				{
					...command,
					action: "plant-grass",
					vegetationId: "7",
					tiles: [{ x: 6, y: 0 }],
				},
			]);
			const saved = parser.parse(
				exportDocument((yield* session.snapshot).document),
			).SaveGame.locations?.[0];
			if (saved?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(
				saved.terrainFeatures?.slice(1).map(({ value }) => value),
			).toMatchObject([
				{
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "2",
					growthStage: 5,
					health: 10,
				},
				{
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "2",
					growthStage: 5,
					health: 10,
				},
				{
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "7",
					growthStage: 0,
					health: 10,
				},
				{
					$type: "StardewValley.TerrainFeatures.Grass",
					grassType: 7,
					numberOfWeeds: 4,
				},
			]);
		}),
);

it.effect(
	"places fruit saplings and empty mature fruit trees at vanilla stages",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				terrainFeatures: [
					{
						key: { X: 0, Y: 1 },
						value: {
							$type: "StardewValley.TerrainFeatures.Tree",
							growthStage: 0,
						},
					},
					{
						key: { X: 4, Y: 1 },
						value: {
							$type: "StardewValley.TerrainFeatures.Flooring",
							whichFloor: "1",
						},
					},
					{
						key: { X: 7, Y: 1 },
						value: { $type: "StardewValley.TerrainFeatures.HoeDirt", state: 0 },
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const map = {
				width: 10,
				height: 3,
				placement: new Set([12, 13, 16, 17, 18]),
				diggable: new Set<number>(),
			};
			const scope = { left: 2, top: 1, right: 8, bottom: 1 };
			const occupancy = readFarmOccupancy(farm);
			const planting = { season: undefined, vegetationId: "633" };
			// Young wild trees reserve spacing too. Flooring can border a mature
			// tree, while bare soil can surround a sapling without blocking growth.
			const saplings = planFarmSoilEdit(
				map,
				occupancy,
				[],
				scope,
				"plant-fruit-sapling",
				planting,
			);
			const mature = planFarmSoilEdit(
				map,
				occupancy,
				[],
				scope,
				"place-fruit-tree",
				planting,
			);
			expect(saplings.tiles).toEqual([{ x: 6, y: 1 }]);
			expect(mature.tiles).toEqual([
				{ x: 3, y: 1 },
				{ x: 6, y: 1 },
			]);

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-soil-edit",
				locationIndex: 0,
				vegetationId: "633",
			} as const;
			yield* session
				.execute([
					{
						...command,
						action: "place-fruit-tree",
						tiles: [
							{ x: 3, y: 1 },
							{ x: 5, y: 1 },
						],
					},
				])
				.pipe(Effect.flip);
			expect(yield* session.snapshot).toEqual(before);
			yield* session.execute([
				{ ...command, action: "place-fruit-tree", tiles: [{ x: 3, y: 1 }] },
				{ ...command, action: "plant-fruit-sapling", tiles: saplings.tiles },
			]);

			const saved = parser.parse(
				exportDocument((yield* session.snapshot).document),
			).SaveGame.locations?.[0];
			if (saved?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			const trees =
				saved.terrainFeatures?.slice(-2).map(({ value }) => value) ?? [];
			expect(trees).toMatchObject([
				{
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "633",
					growthStage: 4,
					daysUntilMature: 0,
					health: 10,
				},
				{
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "633",
					growthStage: 0,
					daysUntilMature: 28,
					health: 10,
				},
			]);
			for (const tree of trees) {
				if (tree.$type !== "StardewValley.TerrainFeatures.FruitTree")
					throw new Error("Missing fruit tree");
				expect(tree.fruit ?? []).toEqual([]);
			}
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect("places clumps only where all four tiles fit and are clear", () =>
	Effect.gen(function* () {
		const document = documentFixture();
		const farm = {
			$type: "StardewValley.Farm",
			name: "Farm",
			terrainFeatures: [
				{
					key: { X: 3, Y: 1 },
					value: { $type: "StardewValley.TerrainFeatures.Grass", grassType: 1 },
				},
			],
		} satisfies NonNullable<typeof document.SaveGame.locations>[number];
		document.SaveGame.locations = [farm];
		const map = {
			width: 5,
			height: 2,
			placement: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]),
			diggable: new Set<number>(),
		};
		const scope = { left: 0, top: 0, right: 4, bottom: 1 };
		const options = { season: undefined, clumpId: "672" };
		const preview = planFarmSoilEdit(
			map,
			readFarmOccupancy(farm),
			[],
			scope,
			"place-clump",
			options,
		);
		expect(preview.tiles).toEqual([{ x: 0, y: 0 }]);
		const single = planFarmSoilEdit(
			map,
			readFarmOccupancy(farm),
			[],
			{ ...scope, right: 0, bottom: 0 },
			"place-clump",
			options,
		);
		expect(single.tiles).toEqual(preview.tiles);

		const session = yield* makeFarmHistory(document);
		const before = yield* session.snapshot;
		const command = {
			type: "farm-soil-edit",
			locationIndex: 0,
			action: "place-clump",
			clumpId: "672",
		} as const;
		// A direct command cannot overlap an existing record or itself.
		for (const x of [1, 2])
			yield* session
				.execute([
					{
						...command,
						tiles: [
							{ x: 0, y: 0 },
							{ x, y: 0 },
						],
					},
				])
				.pipe(Effect.flip);
		expect(yield* session.snapshot).toEqual(before);
		yield* session.execute([{ ...command, tiles: preview.tiles }]);
		const saved = parser.parse(
			exportDocument((yield* session.snapshot).document),
		).SaveGame.locations?.[0];
		if (saved?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
		expect(saved.resourceClumps).toMatchObject([
			{
				$type: "StardewValley.TerrainFeatures.ResourceClump",
				parentSheetIndex: 672,
				width: 2,
				height: 2,
				health: 10,
				tile: { X: 0, Y: 0 },
			},
		]);
		yield* session.undo;
		expect((yield* session.snapshot).document).toEqual(before.document);
	}),
);

// Count by the validator’s stable reason even if its wording changes.
function skippedCount(
	plan: ReturnType<typeof planFarmSoilEdit>,
	kind: LocationProblem["kind"],
) {
	return [...plan.skipped].find(([reason]) => reason.kind === kind)?.[1];
}
