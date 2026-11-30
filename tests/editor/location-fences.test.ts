import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import { makeHistorySession } from "../../src/lib/editor/history.ts";
import { planFarmObjectPlacement } from "../../src/lib/editor/location-object-placement.ts";
import { readFarmOccupancy } from "../../src/lib/editor/location-placement.ts";
import { readRemovalTargets } from "../../src/lib/editor/location-removal.ts";
import {
	exportDocument,
	parser,
	tinyFixture,
} from "../helpers/editor-document.ts";

it.effect(
	"places a fence over flooring and preserves occupied object slots through Undo",
	() =>
		Effect.gen(function* () {
			const document = tinyFixture();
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
			expect(preview).toEqual({ tiles: [{ x: 0, y: 0 }], blocked: 1 });
			const session = yield* makeHistorySession(document);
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
			const document = tinyFixture();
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
			});
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "13",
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
					itemId: "13",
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
	"replaces only matching unprotected objects in place and undoes the whole batch",
	() =>
		Effect.gen(function* () {
			const document = tinyFixture();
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
			// torch is reported and stays in place even during a bulk swap.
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
					{ x: 4, y: 0, previous: "322" },
				],
				blocked: 1,
				problems: ["Wood Fence: Has an attachment."],
			});

			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-fences-place",
				locationIndex: 0,
				itemId: "323",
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

			yield* session.execute([{ ...command, tiles: preview.tiles }]);
			const after = (yield* session.snapshot).document.SaveGame.locations?.[0];
			if (after?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(after.terrainFeatures).toEqual(farm.terrainFeatures);
			expect(
				after.objects?.map(({ key, value }) => [key.X, value.itemId]),
			).toEqual([
				[1, "323"],
				[2, "322"],
				[3, "324"],
				[4, "323"],
			]);
			expect(after.objects?.[0]?.value).toMatchObject({ health: 120 });
			expect(after.objects?.[1]).toEqual(farm.objects[1]);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);
