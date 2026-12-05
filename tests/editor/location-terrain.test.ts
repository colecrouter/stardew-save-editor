import { expect, it } from "vitest";

import { readFarmTerrain } from "../../src/lib/editor/locations/terrain.ts";

it("projects saved terrain independently of which records Reclaim can remove", () => {
	const terrain = readFarmTerrain({
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{
				key: { X: 7, Y: 14 },
				value: {
					$type: "StardewValley.TerrainFeatures.Flooring",
					whichFloor: "12",
				},
			},
			{
				key: { X: 8, Y: 14 },
				value: { $type: "StardewValley.TerrainFeatures.HoeDirt" },
			},
			{
				key: { X: 9, Y: 14 },
				value: {
					$type: "StardewValley.TerrainFeatures.HoeDirt",
					state: 2,
					crop: {},
				},
			},
			{
				key: { X: 10, Y: 14 },
				value: { $type: "StardewValley.TerrainFeatures.Tree", tapped: true },
			},
		],
	});
	expect(terrain).toMatchObject([
		{ kind: "flooring", material: "12", x: 7, y: 14 },
		{ kind: "soil", planted: false, hiddenSoil: false },
		{ kind: "soil", planted: true, hiddenSoil: true },
		{ kind: "tree", label: "Tapped tree" },
	]);
});

it("anchors tree art independently of the saved one-tile footprint", () => {
	const [wild, fruit] = readFarmTerrain({
		$type: "StardewValley.Farm",
		terrainFeatures: [
			{
				key: { X: 6, Y: 14 },
				value: {
					$type: "StardewValley.TerrainFeatures.Tree",
					treeType: "3",
					growthStage: 8,
				},
			},
			{
				key: { X: 29, Y: 51 },
				value: {
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "629",
					growthStage: 4,
					flipped: true,
				},
			},
		],
	});
	expect(wild).toMatchObject({ x: 6, y: 14, width: 1, height: 1 });
	expect(wild?.frames?.[1]).toMatchObject({
		width: 48,
		offsetX: -1,
		offsetY: -5,
	});
	expect(fruit?.frames?.[1]).toMatchObject({
		sourceX: 192,
		sourceY: 80,
		flipped: true,
	});
});

it("uses vanilla clump art only where the saved texture and footprint match", () => {
	const boulder = {
		$type: "StardewValley.TerrainFeatures.ResourceClump",
		parentSheetIndex: 672,
		width: 2,
		height: 2,
	} as const;
	const terrain = readFarmTerrain({
		$type: "StardewValley.Farm",
		terrainFeatures: [{ key: { X: 1, Y: 2 }, value: boulder }],
		resourceClumps: [
			{ ...boulder, tile: { X: 3, Y: 4 } },
			{ ...boulder, tile: { X: 5, Y: 6 }, textureName: "Custom/Rock" },
			{ ...boulder, tile: { X: 7, Y: 8 }, width: 3 },
		],
	});
	// Both save collections resolve the same sprite. Custom records keep
	// their saved bounds for selection and use the generic visual marker.
	expect(terrain).toMatchObject([
		{
			id: "terrain:0",
			label: "Boulder",
			clumpSprite: 672,
			width: 2,
			height: 2,
		},
		{ id: "clump:0", label: "Boulder", clumpSprite: 672, width: 2, height: 2 },
		{ id: "clump:1", label: "Large obstacle", width: 2, height: 2 },
		{ id: "clump:2", label: "Large obstacle", width: 3, height: 2 },
	]);
	expect(
		terrain.slice(2).every((marker) => marker.clumpSprite === undefined),
	).toBe(true);
});
