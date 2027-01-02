import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { expect } from "vitest";

import { planFarmObjectPlacement } from "../../src/lib/editor/locations/object-placement.ts";
import { readFarmOccupancy } from "../../src/lib/editor/locations/placement.ts";
import { readRemovalTargets } from "../../src/lib/editor/locations/removal.ts";
import { makeFarmHistory } from "../helpers/farm-history.ts";
import { applyWithFarmRules, rulesForMap } from "../helpers/farm-map-rules.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";

it("protects a fruit sapling from new object placement in Preview and Apply", () => {
	const document = documentFixture();
	document.SaveGame.whichFarm = "0";
	const farm = {
		$type: "StardewValley.Farm",
		name: "Farm",
		terrainFeatures: [
			{
				key: { X: 30, Y: 19 },
				value: {
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "632",
					daysUntilMature: 15,
				},
			},
		],
	} satisfies NonNullable<typeof document.SaveGame.locations>[number];
	document.SaveGame.locations = [farm];
	const map = rulesForMap("Farm");
	const near = { x: 31, y: 20 };
	const clear = { x: 32, y: 20 };
	const preview = planFarmObjectPlacement(
		map,
		readFarmOccupancy(farm),
		{ left: 31, right: 32, top: 20, bottom: 20 },
		"area",
		undefined,
		"130",
	);
	expect(preview.tiles).toEqual([clear]);
	expect(preview.problems?.map((reason) => reason.message)).toEqual([
		"Fruit tree at (30, 19) needs clear ground around it to grow.",
	]);
	const command = {
		type: "farm-objects-place",
		locationIndex: 0,
		itemId: "130",
	} as const;
	const before = structuredClone(document);
	const rejected = applyWithFarmRules(document, {
		...command,
		tiles: [clear, near],
	});
	expect(Result.isFailure(rejected) && rejected.failure.message).toContain(
		"needs clear ground",
	);
	expect(document).toEqual(before);
	expect(
		Result.isSuccess(
			applyWithFarmRules(document, { ...command, tiles: preview.tiles }),
		),
	).toBe(true);
});

it.effect(
	"places a fence over flooring and preserves occupied object slots through Undo",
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
							$type: "StardewValley.TerrainFeatures.Flooring",
							whichFloor: "8",
						},
					},
				],
				objects: [
					{
						key: { X: 1, Y: 0 },
						value: {
							$type: "StardewValley.Fence",
							itemId: "325",
							isGate: true,
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			// Flooring permits a new object. A gate occupies its own object slot.
			const preview = planFarmObjectPlacement(
				{ width: 2, height: 1, placement: new Set([0, 1]) },
				readFarmOccupancy(farm),
				{ left: 0, top: 0, right: 1, bottom: 0 },
				"perimeter",
			);
			expect(preview).toEqual({
				tiles: [{ x: 0, y: 0 }],
				blocked: 1,
				problems: [
					expect.objectContaining({
						message: "Some tiles are already occupied.",
					}),
				],
			});
			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			yield* session.execute([
				{
					type: "farm-fences-place",
					locationIndex: 0,
					itemId: "322",
					tiles: preview.tiles,
				},
			]);
			const after = (yield* session.snapshot).document.SaveGame.locations?.[0];
			expect(after?.terrainFeatures).toEqual(farm.terrainFeatures);
			expect(after?.objects).toMatchObject([
				farm.objects[0],
				{
					key: { X: 0, Y: 0 },
					value: {
						$type: "StardewValley.Fence",
						itemId: "322",
						health: 56,
						maxHealth: 56,
					},
				},
			]);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"places independent idle machines over flooring and rejects blocked batches atomically",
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
							$type: "StardewValley.TerrainFeatures.Flooring",
							whichFloor: "8",
						},
					},
				],
				objects: [
					{
						key: { X: 2, Y: 0 },
						value: { $type: "StardewValley.Object", itemId: "12" },
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			// The path is allowed, the existing object and static blocker are
			// excluded, and the two free slots get independent machine state.
			const preview = planFarmObjectPlacement(
				{ width: 4, height: 1, placement: new Set([0, 1, 2]) },
				readFarmOccupancy(farm),
				{ left: 0, top: 0, right: 3, bottom: 0 },
				"area",
			);
			expect(preview).toEqual({
				tiles: [
					{ x: 0, y: 0 },
					{ x: 1, y: 0 },
				],
				blocked: 2,
				problems: [
					expect.objectContaining({
						message: "Some tiles are already occupied.",
					}),
					expect.objectContaining({
						message: "The map blocks placement on some tiles.",
					}),
				],
			});
			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "21",
			} as const;
			yield* session
				.execute([
					{
						...command,
						tiles: [
							{ x: 0, y: 0 },
							{ x: 2, y: 0 },
						],
					},
				])
				.pipe(Effect.flip);
			expect((yield* session.snapshot).document).toEqual(before.document);

			yield* session.execute([{ ...command, tiles: preview.tiles }]);
			const placed = (yield* session.snapshot).document;
			// Verify that the same records survive the production XML round trip.
			const after = parser.parse(exportDocument(placed)).SaveGame
				.locations?.[0];
			if (after?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(after.terrainFeatures).toEqual(farm.terrainFeatures);
			expect(after.objects?.[0]).toMatchObject({
				key: { X: 2, Y: 0 },
				value: { itemId: "12" },
			});
			for (const [index, tile] of preview.tiles.entries()) {
				const value = after.objects?.[index + 1]?.value;
				expect(value).toMatchObject({
					$type: "StardewValley.Object",
					itemId: "21",
					bigCraftable: true,
					minutesUntilReady: 0,
					readyForHarvest: false,
					tileLocation: { X: tile.x, Y: tile.y },
					boundingBox: {
						X: tile.x * 64,
						Y: tile.y * 64,
						Width: 64,
						Height: 64,
					},
				});
				// The XML codec restores absent held-item fields as null.
				expect(value).toHaveProperty("heldObject", null);
			}
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"confirms a fence attachment discard before replacing the matching batch with gates",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const wood = {
				$type: "StardewValley.Fence",
				itemId: "322",
				name: "Wood Fence",
			} as const;
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{ key: { X: 1, Y: 0 }, value: { ...wood, health: 6 } },
					{
						key: { X: 2, Y: 0 },
						value: { ...wood, heldObject: { $type: "StardewValley.Torch" } },
					},
					{ key: { X: 3, Y: 0 }, value: { ...wood, itemId: "324" } },
					{ key: { X: 4, Y: 0 }, value: { ...wood, health: 14 } },
				],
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

			// Empty tiles and other materials are outside Replace. An attached
			// torch counts toward the confirmation for the whole batch.
			const preview = planFarmObjectPlacement(
				{ width: 5, height: 1, placement: new Set([0, 1, 2, 3, 4]) },
				readFarmOccupancy(farm),
				{ left: 0, top: 0, right: 4, bottom: 0 },
				"area",
				{ itemId: "322", targets: readRemovalTargets(farm) },
			);
			expect(preview).toEqual({
				tiles: [
					{ x: 1, y: 0, previous: "322" },
					{ x: 2, y: 0, previous: "322", discard: { attachments: 1 } },
					{ x: 4, y: 0, previous: "322" },
				],
				blocked: 0,
			});

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-fences-place",
				locationIndex: 0,
				itemId: "325",
				replaceItemId: "322",
			} as const;
			// The command retests protections and rejects the entire invalid
			// batch before it writes the first replacement.
			yield* session
				.execute([
					{
						...command,
						tiles: [
							{ x: 1, y: 0 },
							{ x: 2, y: 0 },
						],
					},
				])
				.pipe(Effect.flip);
			yield* session
				.execute([
					{
						...command,
						type: "farm-objects-place",
						itemId: "12",
						tiles: preview.tiles,
					},
				])
				.pipe(Effect.flip);
			expect((yield* session.snapshot).document).toEqual(before.document);

			yield* session.execute([
				{ ...command, tiles: preview.tiles, discardConfirmed: true },
			]);
			const after = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (after?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(after.terrainFeatures).toEqual(farm.terrainFeatures);
			expect(
				after.objects?.map(({ key, value }) => [key.X, value.itemId]),
			).toEqual([
				[1, "325"],
				[2, "325"],
				[3, "324"],
				[4, "325"],
			]);
			expect(after.objects?.[0]?.value).toMatchObject({
				$type: "StardewValley.Fence",
				health: 400,
				maxHealth: 200,
				isGate: true,
				gatePosition: 0,
			});
			expect(after.objects?.[1]?.value).not.toHaveProperty("heldObject");
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"replaces a decorated sign with a fresh sign after confirmation",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: { X: 1, Y: 0 },
						value: {
							$type: "StardewValley.Objects.Sign",
							itemId: "37",
							bigCraftable: true,
							displayItem: { $type: "StardewValley.Object", itemId: "388" },
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			const session = yield* makeFarmHistory(document);
			const command = {
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "38",
				replaceItemId: "37",
				tiles: [{ x: 1, y: 0 }],
			} as const;
			// Sign replacement discards its owned display without converting the
			// destination to an ordinary Object that would lose sign behavior.
			yield* session.execute([command]).pipe(Effect.flip);
			yield* session.execute([{ ...command, discardConfirmed: true }]);
			const placed = (yield* session.snapshot).document;
			const after = parser.parse(exportDocument(placed)).SaveGame
				.locations?.[0];
			if (after?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(after.objects?.[0]?.value).toMatchObject({
				$type: "StardewValley.Objects.Sign",
				itemId: "38",
				bigCraftable: true,
				displayItem: null,
			});
		}),
);

it.effect(
	"places a local chest and preserves its contents and handles through replacement",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const color = { R: 128, G: 40, B: 80, A: 255 };
			const items = Array.from({ length: 61 }, (_, slot) =>
				slot === 60
					? ({
							$type: "StardewValley.Object",
							itemId: "388",
							stack: 7,
						} as const)
					: null,
			);
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: { X: 0, Y: 0 },
						value: {
							$type: "StardewValley.Objects.Chest",
							itemId: "BigChest",
							playerChest: true,
							specialChestType: "BigChest",
							playerChoiceColor: color,
							items,
						},
					},
					{
						key: { X: 1, Y: 0 },
						value: {
							$type: "StardewValley.Objects.Chest",
							itemId: "BigChest",
							playerChest: true,
							specialChestType: "BigChest",
							items: Array.from({ length: 37 }, () => ({
								$type: "StardewValley.Object",
								itemId: "388",
							})),
						},
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];

			// Preview only chests whose occupied slots fit the destination.
			const preview = planFarmObjectPlacement(
				{ width: 3, height: 1, placement: new Set([0, 1, 2]) },
				readFarmOccupancy(farm),
				{ left: 0, top: 0, right: 2, bottom: 0 },
				"area",
				{
					itemId: "BigChest",
					destinationId: "232",
					targets: readRemovalTargets(farm),
				},
			);
			expect(preview).toEqual({
				tiles: [{ x: 0, y: 0, previous: "BigChest" }],
				blocked: 1,
				problems: [
					expect.objectContaining({
						message:
							"The replacement chest holds 36 slots, but this chest uses 37.",
					}),
				],
			});

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "232",
			} as const;
			// Direct commands also reject an over-capacity chest before writing any tile.
			yield* session
				.execute([
					{
						...command,
						replaceItemId: "BigChest",
						tiles: [
							{ x: 0, y: 0 },
							{ x: 1, y: 0 },
						],
					},
				])
				.pipe(Effect.flip);
			expect(yield* session.snapshot).toEqual(before);

			yield* session.execute([
				{ ...command, replaceItemId: "BigChest", tiles: preview.tiles },
			]);
			const after = yield* session.snapshot;
			const owner = "chest:locations.0.objects.0";
			const replaced = after.document.SaveGame.locations?.[0];
			if (replaced?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(replaced.objects?.[0]?.value).toMatchObject({
				$type: "StardewValley.Objects.Chest",
				itemId: "232",
				specialChestType: "None",
				currentLidFrame: 233,
				playerChoiceColor: color,
				lidFrameCount: 5,
				items: [items[60]],
			});
			expect(after.identities[owner]).toHaveLength(36);
			expect(after.identities[owner]?.[0]).toBe(before.identities[owner]?.[60]);
			yield* session.undo;
			expect((yield* session.snapshot).identities).toEqual(before.identities);

			yield* session.execute([
				{ ...command, itemId: "BigStoneChest", tiles: [{ x: 2, y: 0 }] },
			]);
			const placed = yield* session.snapshot;
			const roundTrip = parser.parse(exportDocument(placed.document)).SaveGame
				.locations?.[0];
			if (roundTrip?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(roundTrip.objects?.[2]?.value).toMatchObject({
				$type: "StardewValley.Objects.Chest",
				itemId: "BigStoneChest",
				playerChest: true,
				specialChestType: "BigChest",
				currentLidFrame: 329,
			});
			expect(placed.identities["chest:locations.0.objects.2"]).toHaveLength(70);
		}),
);

it.effect("places sprinklers and workbenches with their own save fields", () =>
	Effect.gen(function* () {
		const document = documentFixture();
		const farm = { $type: "StardewValley.Farm", name: "Farm" } as const;
		document.SaveGame.locations = [farm];
		const preview = planFarmObjectPlacement(
			{
				width: 2,
				height: 1,
				placement: new Set([0, 1]),
				noSprinklers: new Set([1]),
			},
			readFarmOccupancy(farm),
			{ left: 0, top: 0, right: 1, bottom: 0 },
			"area",
			undefined,
			"621",
		);
		expect(preview).toEqual({
			tiles: [{ x: 0, y: 0 }],
			blocked: 1,
			problems: [
				expect.objectContaining({
					message: "The map blocks sprinklers on some tiles.",
				}),
			],
		});
		const session = yield* makeFarmHistory(document);
		const before = yield* session.snapshot;
		yield* session.execute([
			{
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "621",
				tiles: preview.tiles,
			},
			{
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "208",
				tiles: [{ x: 1, y: 0 }],
			},
		]);
		const saved = parser.parse(
			exportDocument((yield* session.snapshot).document),
		).SaveGame.locations?.[0];
		if (saved?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
		expect(saved.objects?.[0]?.value).toMatchObject({
			$type: "StardewValley.Object",
			itemId: "621",
			parentSheetIndex: 621,
			bigCraftable: false,
			category: -8,
		});
		expect(saved.objects?.[1]?.value).toMatchObject({
			$type: "StardewValley.Objects.Workbench",
			itemId: "208",
			bigCraftable: true,
		});
		yield* session.undo;
		expect((yield* session.snapshot).document).toEqual(before.document);
	}),
);

it.effect("places a vanilla torch and a rain-watered empty Garden Pot", () =>
	Effect.gen(function* () {
		const document = documentFixture();
		document.SaveGame.isRaining = true;
		document.SaveGame.locations = [
			{ $type: "StardewValley.Farm", name: "Farm" },
		];
		const session = yield* makeFarmHistory(document);
		const before = yield* session.snapshot;
		yield* session.execute([
			{
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "93",
				tiles: [{ x: 0, y: 0 }],
			},
			{
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "62",
				tiles: [{ x: 1, y: 0 }],
			},
		]);
		const farm = parser.parse(
			exportDocument((yield* session.snapshot).document),
		).SaveGame.locations?.[0];
		if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
		expect(farm.objects?.map(({ value }) => value)).toMatchObject([
			{ $type: "StardewValley.Torch", itemId: "93", bigCraftable: false },
			{
				$type: "StardewValley.Objects.IndoorPot",
				itemId: "62",
				showNextIndex: true,
				hoeDirt: { state: 1 },
			},
		]);
		yield* session.undo;
		expect((yield* session.snapshot).document).toEqual(before.document);
	}),
);

it.effect("places a Crab Pot only on a valid run of water", () =>
	Effect.gen(function* () {
		const document = documentFixture();
		const farm = { $type: "StardewValley.Farm", name: "Farm" } as const;
		document.SaveGame.locations = [farm];
		const preview = planFarmObjectPlacement(
			{
				width: 4,
				height: 1,
				placement: new Set([3]),
				water: new Set([0, 1, 2]),
				noCrabPots: new Set<number>(),
			},
			readFarmOccupancy(farm),
			{ left: 0, top: 0, right: 3, bottom: 0 },
			"area",
			undefined,
			"710",
		);
		expect(preview.tiles).toEqual([{ x: 1, y: 0 }]);
		expect(preview.blocked).toBe(3);
		const session = yield* makeFarmHistory(document, {
			water: new Set([0, 1, 2]),
		});
		yield* session.execute([
			{
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "710",
				tiles: preview.tiles,
			},
		]);
		const saved = parser.parse(
			exportDocument((yield* session.snapshot).document),
		).SaveGame.locations?.[0];
		if (saved?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
		expect(saved.objects?.[0]?.value).toMatchObject({
			$type: "StardewValley.Objects.CrabPot",
			itemId: "710",
			type: "interactive",
			category: 0,
			owner: document.SaveGame.player.UniqueMultiplayerID,
		});
	}),
);
