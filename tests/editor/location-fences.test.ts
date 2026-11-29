import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import { makeHistorySession } from "../../src/lib/editor/history.ts";
import { planFencePlacement } from "../../src/lib/editor/location-fences.ts";
import { readFarmOccupancy } from "../../src/lib/editor/location-placement.ts";
import { tinyFixture } from "../helpers/editor-document.ts";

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
			const preview = planFencePlacement(
				{ width: 2, height: 1, placement: new Set([0, 1]) },
				readFarmOccupancy(farm),
				"farm",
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
