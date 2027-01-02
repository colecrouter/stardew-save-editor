import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import {
	farmFurnitureChoices,
	previewFarmFurniture,
} from "../../src/lib/editor/locations/furniture-placement.ts";
import { readFarmOccupancy } from "../../src/lib/editor/locations/placement.ts";
import { makeFarmHistory } from "../helpers/farm-history.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";

it.effect(
	"rotates a bench footprint and round-trips its saved art and collision box",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			const farm = {
				$type: "StardewValley.Farm",
				name: "Farm",
				objects: [
					{
						key: { X: 2, Y: 1 },
						value: { $type: "StardewValley.Object", itemId: "12" },
					},
				],
			} satisfies NonNullable<typeof document.SaveGame.locations>[number];
			document.SaveGame.locations = [farm];
			const bench = farmFurnitureChoices.find(({ id }) => id === "192");
			if (!bench) throw new Error("Missing Oak Bench");
			const map = { width: 3, height: 3, placement: new Set([4, 5, 7]) };
			const selection = { left: 1, top: 1, right: 2, bottom: 2 };
			const occupancy = readFarmOccupancy(farm);

			// The same anchor fails horizontally and fits after rotation.
			expect(
				previewFarmFurniture(map, occupancy, selection, bench, 0).problem
					?.message,
			).toContain("occupied");
			const rotated = previewFarmFurniture(map, occupancy, selection, bench, 3);
			expect(rotated).toEqual({
				anchor: { x: 1, y: 1 },
				tiles: [
					{ x: 1, y: 1 },
					{ x: 1, y: 2 },
				],
				problem: undefined,
			});

			const session = yield* makeFarmHistory(document);
			const before = yield* session.snapshot;
			const command = {
				type: "farm-furniture-place",
				locationIndex: 0,
				itemId: bench.id,
				anchor: rotated.anchor,
			} as const;
			yield* session.execute([{ ...command, rotation: 0 }]).pipe(Effect.flip);
			yield* session.execute([{ ...command, rotation: 3 }]);
			const saved = parser.parse(
				exportDocument((yield* session.snapshot).document),
			).SaveGame.locations?.[0];
			if (saved?.$type !== "StardewValley.Farm")
				throw new Error("Missing farm");
			expect(saved.furniture?.[0]).toMatchObject({
				$type: "StardewValley.Objects.Furniture",
				itemId: "192",
				currentRotation: 3,
				flipped: true,
				boundingBox: { X: 64, Y: 64, Width: 64, Height: 128 },
				defaultBoundingBox: { X: 64, Y: 64, Width: 128, Height: 64 },
				sourceRect: { X: 32, Y: 96, Width: 16, Height: 48 },
			});
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);
