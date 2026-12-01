import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import buildings from "$generated/buildings.json";

import {
	readFarmMoveMembers,
	summarizeFarmGroupSelection,
} from "../../src/lib/editor/locations/group-move.ts";
import { readFarmTerrain } from "../../src/lib/editor/locations/terrain.ts";

it("accounts for the full footprints of records touched by the selection", () => {
	const farm: Parameters<typeof readFarmMoveMembers>[0] = {
		$type: "StardewValley.Farm",
		objects: [
			{
				key: { X: 3, Y: 2 },
				value: {
					$type: "StardewValley.Object",
					itemId: "390",
					name: "Stone",
				},
			},
		],
		terrainFeatures: [
			{
				key: { X: 3, Y: 2 },
				value: {
					$type: "StardewValley.TerrainFeatures.Flooring",
					whichFloor: "0",
				},
			},
			{
				key: { X: 6, Y: 2 },
				value: { $type: "StardewValley.TerrainFeatures.Grass" },
			},
		],
		resourceClumps: [
			{
				$type: "StardewValley.TerrainFeatures.ResourceClump",
				tile: { X: 2, Y: 3 },
				parentSheetIndex: 600,
				width: 2,
				height: 2,
			},
		],
	};
	const members = readFarmMoveMembers(farm);
	const terrain = readFarmTerrain(farm);
	const scope = { left: 3, top: 2, right: 3, bottom: 3 };

	// Flooring shares the stone's tile. Touching the clump edge selects the
	// full clump, and the stone still blocks the whole copy.
	const summary = summarizeFarmGroupSelection(scope, members, terrain, false);
	expect(summary.members.map(({ kind }) => kind)).toEqual([
		"object",
		"flooring",
		"clump",
	]);
	expect(summary.staying.size).toBe(0);
	expect(summary.move).toMatchObject({
		operation: "move",
		status: "needs-destination",
		count: 3,
	});
	expect(summary.copy).toMatchObject({
		operation: "copy",
		status: "blocked",
		count: 0,
	});
	expect([...summary.copy.problems]).toEqual([
		"Stone is not supported by Copy.",
	]);

	// Unknown geometry blocks the whole operation, even when known members fit.
	const incomplete = summarizeFarmGroupSelection(
		{ left: 0, top: 0, right: 7, bottom: 7 },
		members,
		terrain,
		true,
	);
	expect(incomplete.counts.terrain).toBe(1);
	expect(incomplete.move.count).toBe(0);
	expect([...incomplete.move.problems]).toContain(
		"Some saved records have unknown footprints.",
	);
});

it("documents capabilities for every generated location edit record and building definition", () => {
	const coverage = readFileSync(
		new URL("../../docs/locations-editing-coverage.md", import.meta.url),
		"utf8",
	);
	// Read the classes from the generated unions so expanding a union requires
	// an explicit decision in the coverage inventory. The codec entry point
	// re-exports these unions from the namespace that declares each one.
	for (const [namespace, family] of [
		["StardewValley", "Object"],
		["StardewValley.Objects", "Objects_Furniture"],
		["StardewValley.Buildings", "Buildings_Building"],
		["StardewValley.TerrainFeatures", "TerrainFeatures_TerrainFeature"],
		["StardewValley.TerrainFeatures", "TerrainFeatures_ResourceClump"],
		["StardewValley.TerrainFeatures", "TerrainFeatures_LargeTerrainFeature"],
	]) {
		const generated = readFileSync(
			new URL(
				`../../generated/save-format/save/${namespace}.ts`,
				import.meta.url,
			),
			"utf8",
		);
		const union = generated.match(
			new RegExp(`^export type T_StardewValley_${family} = (.*?);$`, "m"),
		)?.[1];
		if (union === undefined)
			throw new Error(`Missing generated union: ${family}`);
		for (const [, name] of union.matchAll(
			/\$type: "StardewValley\.(?:[\w]+\.)*([\w]+)"/g,
		))
			expect(coverage, `${family}: ${name}`).toContain(`\`${name}\``);
	}

	// Check building names individually because several definitions share a class.
	const buildingSection = coverage
		.split("## Buildings and associated records")[1]
		?.split("## Remaining work")[0]
		?.replace(/\s+/g, " ");
	for (const { name } of buildings)
		expect(buildingSection, name).toContain(`\`${name}\``);
});
