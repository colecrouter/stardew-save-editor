import { expect, it } from "vitest";

import { compareMap } from "../../src/lib/editor/locations/map-comparison.ts";
import { calendarSoilFixture } from "../helpers/fixtures/farm.ts";

it("compares moisture by tile despite reordered entries and skips ambiguous anchors", () => {
	const baseline = calendarSoilFixture();
	const current = structuredClone(baseline);
	const farm = current.SaveGame.locations?.find(
		(row) => row?.$type === "StardewValley.Farm",
	);
	if (farm?.$type !== "StardewValley.Farm" || !farm.terrainFeatures)
		throw new Error("Missing soil");
	const rows = farm.terrainFeatures;
	rows.reverse();
	expect(compareMap(baseline, current)).toEqual([]);
	const target = rows[0];
	if (target?.value.$type !== "StardewValley.TerrainFeatures.HoeDirt")
		throw new Error("Missing tile");
	target.value.state = 1;
	expect(compareMap(baseline, current).map((row) => row.map)).toMatchObject([
		{
			tiles: [{ x: 2, y: 1 }],
			before: { moisture: 0 },
			after: { moisture: 1 },
		},
	]);
	// A duplicate key cannot identify which record changed.
	rows.push(structuredClone(target));
	expect(compareMap(baseline, current)).toEqual([]);
});

it("keeps an object's source and destination separate from flooring on the same tile", () => {
	const original = calendarSoilFixture();
	const farm = original.SaveGame.locations?.find(
		(row) => row?.$type === "StardewValley.Farm",
	);
	if (farm?.$type !== "StardewValley.Farm") throw new Error("Missing farm");
	farm.terrainFeatures = [
		{
			key: { X: 1, Y: 1 },
			value: {
				$type: "StardewValley.TerrainFeatures.Flooring",
				whichFloor: "8",
			},
		},
	];
	farm.objects = [
		{
			key: { X: 1, Y: 1 },
			value: { $type: "StardewValley.Object", name: "Supplies" },
		},
	];
	const current = structuredClone(original);
	const target = current.SaveGame.locations?.find(
		(row) => row?.$type === "StardewValley.Farm",
	);
	if (target?.$type !== "StardewValley.Farm" || !target.objects?.[0])
		throw new Error("Missing object");
	target.objects[0].key.X = 2;
	expect(
		compareMap(original, current).map((change) => change.map),
	).toMatchObject([
		{
			layer: "object",
			tiles: [{ x: 1, y: 1 }],
			before: { name: "Supplies" },
			after: null,
		},
		{
			layer: "object",
			tiles: [{ x: 2, y: 1 }],
			before: null,
			after: { name: "Supplies" },
		},
	]);
	// Returning the record to its original anchor clears both changes.
	target.objects[0].key.X = 1;
	expect(compareMap(original, current)).toEqual([]);
});
