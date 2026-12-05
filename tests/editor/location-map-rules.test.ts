import { Result } from "effect";
import { expect, it } from "vitest";

import { applyResult } from "../../src/lib/editor/domain.ts";
import { rulesForMap } from "../../src/lib/editor/locations/map-rules.ts";
import { tinyFixture } from "../helpers/editor-document.ts";

it("validates direct farm commands against the saved layout before writing", () => {
	const document = tinyFixture();
	document.SaveGame.whichFarm = "0";
	document.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			objects: [
				{
					key: { X: 30, Y: 20 },
					value: { $type: "StardewValley.Fence", itemId: "322" },
				},
			],
		},
	];
	const before = structuredClone(document);
	const anchor = { x: 30, y: 20 };
	expect(rulesForMap("Farm").width).toBe(80);
	for (const type of ["farm-group-move", "farm-group-copy"] as const)
		expect(
			Result.isFailure(
				applyResult(document, {
					type,
					locationIndex: 0,
					anchor,
					destination: { x: 90, y: 10 },
					sources: [{ kind: "object", index: 0, ...anchor }],
				}),
			),
		).toBe(true);
	const rules = rulesForMap("Farm");
	const dry = [...rules.placement].find((index) => !rules.water.has(index));
	if (dry === undefined) throw new Error("Missing dry farm tile");
	expect(
		Result.isFailure(
			applyResult(document, {
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "710",
				tiles: [{ x: dry % rules.width, y: Math.floor(dry / rules.width) }],
			}),
		),
	).toBe(true);
	expect(document).toEqual(before);
});

it("honors the Meadowlands tree override without allowing grass", () => {
	const document = tinyFixture();
	document.SaveGame.whichFarm = "MeadowlandsFarm";
	document.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
	// The Back tile at this coordinate declares both CanPlantTrees and NoSpawn.
	const tiles = [{ x: 63, y: 5 }];
	const command = { type: "farm-soil-edit", locationIndex: 0, tiles } as const;
	expect(
		Result.isFailure(
			applyResult(document, {
				...command,
				action: "plant-grass",
				vegetationId: "1",
			}),
		),
	).toBe(true);
	expect(
		Result.isSuccess(
			applyResult(document, {
				...command,
				action: "plant-tree-seed",
				vegetationId: "1",
			}),
		),
	).toBe(true);
});

it("uses the relocated greenhouse's dirt for direct soil commands", () => {
	const document = tinyFixture();
	document.SaveGame.whichFarm = "0";
	const farm = {
		$type: "StardewValley.Farm",
		name: "Farm",
		greenhouseMoved: false,
	} as const;
	document.SaveGame.locations = [farm];
	const command = {
		type: "farm-soil-edit",
		action: "till",
		locationIndex: 0,
		tiles: [{ x: 29, y: 12 }],
	} as const;
	expect(Result.isFailure(applyResult(document, command))).toBe(true);
	document.SaveGame.locations = [{ ...farm, greenhouseMoved: true }];
	expect(Result.isSuccess(applyResult(document, command))).toBe(true);
});
