import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import { makeHistorySession } from "../../src/lib/editor/history.ts";
import { readFarmOccupancy } from "../../src/lib/editor/location-placement.ts";
import { planFarmSoilEdit } from "../../src/lib/editor/location-soil.ts";
import { readFarmTerrain } from "../../src/lib/editor/location-terrain.ts";
import {
	exportDocument,
	parser,
	tinyFixture,
} from "../helpers/editor-document.ts";

it.effect(
	"tills only clear diggable ground, waters saved soil and protects planted or special soil from untilling",
	() =>
		Effect.gen(function* () {
			const document = tinyFixture();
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
					"farm",
					action,
				);
			const till = plan(farm, "till");
			expect(till.tiles).toEqual([{ x: 0, y: 0 }]);
			expect(till.skipped.get("Occupied ground")).toBe(2);
			expect(till.skipped.get("Ground cannot be tilled")).toBe(1);

			const session = yield* makeHistorySession(document);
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
			expect(plan(reloaded, "water").skipped.get("Already watered")).toBe(3);

			// Recheck the full batch at Apply. A protected tile must leave even
			// the eligible tile untouched on failure.
			const untill = plan(reloaded, "untill");
			expect(untill.tiles).toEqual([{ x: 0, y: 0 }]);
			expect(untill.skipped.get("Planted soil")).toBe(1);
			expect(untill.skipped.get("Special or custom soil")).toBe(1);
			expect(untill.skipped.get("Fertilized soil")).toBe(1);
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
