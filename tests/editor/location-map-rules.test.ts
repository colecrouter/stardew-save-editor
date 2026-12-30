import { Effect, Result } from "effect";
import { expect, it, vi } from "vitest";

import { CalendarSeason } from "../../src/lib/editor/calendar/calendarSeason.ts";
import { previewFarmBuilding } from "../../src/lib/editor/locations/building-move.ts";
import { farmMapRulesResource } from "../../src/lib/editor/locations/farm-map-rules.ts";
import { farmSeedsResource } from "../../src/lib/editor/locations/farm-seeds.ts";
import { planFlooringPlacement } from "../../src/lib/editor/locations/flooring.ts";
import {
	farmFurnitureChoices,
	previewFarmFurniture,
} from "../../src/lib/editor/locations/furniture-placement.ts";
import {
	previewFarmGroupMove,
	readFarmMoveMembers,
} from "../../src/lib/editor/locations/group-move.ts";
import { planFarmObjectPlacement } from "../../src/lib/editor/locations/object-placement.ts";
import { readFarmOccupancy } from "../../src/lib/editor/locations/placement.ts";
import { planFarmSoilEdit } from "../../src/lib/editor/locations/soil.ts";
import { readFarmTerrain } from "../../src/lib/editor/locations/terrain.ts";
import {
	applyResult,
	prepareEffect,
	type ResolvedMutation,
} from "../../src/lib/editor/session/domain.ts";
import { applyWithFarmRules, rulesForMap } from "../helpers/farm-map-rules.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";

it("reserves the farmhouse mailbox outside the saved building rectangle", () => {
	const document = documentFixture();
	document.SaveGame.whichFarm = "0";
	const farm = {
		$type: "StardewValley.Farm",
		name: "Farm",
		buildings: [
			{
				$type: "StardewValley.Buildings.Building",
				buildingType: "Farmhouse",
				tileX: 59,
				tileY: 12,
				tilesWide: 9,
				tilesHigh: 5,
				humanDoor: { X: 5, Y: 2 },
			},
		],
		objects: [
			{
				key: { X: 30, Y: 20 },
				value: { $type: "StardewValley.Fence", itemId: "322" },
			},
		],
	} satisfies Parameters<typeof readFarmOccupancy>[0];
	document.SaveGame.locations = [farm];
	const map = rulesForMap("Farm");
	const mailbox = { x: 68, y: 16 };
	// The static map alone allows placement here. The saved farmhouse's
	// catalog-relative exterior tile must prevent all new occupants.
	expect(map.placement.has(mailbox.y * map.width + mailbox.x)).toBe(true);
	const occupancy = readFarmOccupancy(farm);
	const scope = { left: 68, right: 68, top: 16, bottom: 16 };
	expect(
		planFarmObjectPlacement(map, occupancy, scope, "area", undefined, "130")
			.tiles,
	).toEqual([]);
	expect(
		planFlooringPlacement(map, occupancy, [], scope, "8", { kind: "empty" })
			.tiles,
	).toEqual([]);
	const members = readFarmMoveMembers(farm).filter(
		({ kind }) => kind === "object",
	);
	const anchor = { x: 30, y: 20 };
	expect(
		previewFarmGroupMove(members, anchor, mailbox, occupancy, map).problem
			?.message,
	).toContain("Farmhouse exterior fixture");
	const before = structuredClone(document);
	const placement = applyWithFarmRules(document, {
		type: "farm-objects-place",
		locationIndex: 0,
		itemId: "130",
		tiles: [mailbox],
	});
	const move = applyWithFarmRules(document, {
		type: "farm-group-move",
		locationIndex: 0,
		sources: members,
		anchor,
		destination: mailbox,
	});
	expect(Result.isFailure(placement) && placement.failure.message).toContain(
		"Farmhouse exterior fixture",
	);
	expect(Result.isFailure(move) && move.failure.message).toContain(
		"Farmhouse exterior fixture",
	);
	expect(document).toEqual(before);
});

it("protects sapling growth across farm tools while allowing bare tilling", async () => {
	const document = documentFixture();
	document.SaveGame.currentSeason = "spring";
	const farm = {
		$type: "StardewValley.Farm",
		name: "Farm",
		terrainFeatures: [
			{
				key: { X: 2, Y: 2 },
				value: {
					$type: "StardewValley.TerrainFeatures.FruitTree",
					treeId: "632",
					daysUntilMature: 15,
				},
			},
		],
	} satisfies Parameters<typeof readFarmOccupancy>[0];
	document.SaveGame.locations = [farm];
	// The synthetic map isolates saved sapling clearance from map scenery.
	const ground = new Set(Array.from({ length: 100 }, (_, index) => index));
	const map = {
		width: 10,
		height: 10,
		placement: ground,
		buildable: ground,
		diggable: ground,
		water: new Set<number>(),
		noCrabPots: new Set<number>(),
		noTrees: new Set<number>(),
		noGrass: new Set<number>(),
		noSprinklers: new Set<number>(),
	};
	const anchor = { x: 3, y: 3 };
	const scope = { left: 3, right: 3, top: 3, bottom: 3 };
	const occupancy = readFarmOccupancy(farm);
	const terrain = readFarmTerrain(farm);
	const chair = farmFurnitureChoices[0];
	const problem = "Fruit tree at (2, 2) needs clear ground around it to grow.";
	const soil = {
		type: "farm-soil-edit",
		locationIndex: 0,
		tiles: [anchor],
	} as const;
	expect(
		previewFarmBuilding(map, occupancy, anchor, "Coop")?.problem?.message,
	).toBe(problem);
	expect(
		previewFarmFurniture(map, occupancy, scope, chair, 0).problem?.message,
	).toBe(problem);
	expect(
		planFlooringPlacement(map, occupancy, terrain, scope, "8", {
			kind: "empty",
		}).tiles,
	).toEqual([]);
	for (const action of [
		"place-clump",
		"plant-grass",
		"plant-tree-seed",
	] as const)
		expect(
			planFarmSoilEdit(map, occupancy, terrain, scope, action, {
				clumpId: "600",
				vegetationId: "1",
				season: undefined,
			}).skipped,
		).toEqual(new Map([[{ kind: "growth", x: 2, y: 2, message: problem }, 1]]));
	const commands: ResolvedMutation[] = [
		{
			type: "farm-building-place",
			locationIndex: 0,
			anchor,
			buildingType: "Coop",
		},
		{
			type: "farm-furniture-place",
			locationIndex: 0,
			anchor,
			rotation: 0,
			itemId: chair.id,
		},
		{
			type: "farm-flooring-place",
			locationIndex: 0,
			material: "8",
			tiles: [anchor],
		},
		{ ...soil, action: "place-clump", clumpId: "600" },
		{ ...soil, action: "plant-grass", vegetationId: "1" },
		{ ...soil, action: "plant-tree-seed", vegetationId: "1" },
	];
	const before = structuredClone(document);
	for (const command of commands) {
		const applied = applyResult(document, command, undefined, map);
		// Apply preserves the preview’s cause and coordinates for a live language switch.
		expect(Result.isFailure(applied) && applied.failure).toMatchObject({
			problem: { kind: "growth", x: 2, y: 2 },
		});
		expect(Result.isFailure(applied) && applied.failure.message).toBe(problem);
	}
	expect(document).toEqual(before);
	expect(
		Result.isSuccess(
			applyResult(document, { ...soil, action: "till" }, undefined, map),
		),
	).toBe(true);
	// A bare tile is safe, but the same tile becomes a blocker with a crop.
	const seeds = await farmSeedsResource.promise;
	const crop = { ...soil, action: "plant", seedId: "472" } as const;
	expect(
		planFarmSoilEdit(
			map,
			readFarmOccupancy(farm),
			readFarmTerrain(farm),
			scope,
			"plant",
			{
				seed: seeds.choices.find(({ id }) => id === crop.seedId),
				season: CalendarSeason.Spring,
			},
		).skipped,
	).toEqual(new Map([[{ kind: "growth", x: 2, y: 2, message: problem }, 1]]));
	const planted = applyResult(document, crop, undefined, map, undefined, seeds);
	expect(Result.isFailure(planted) && planted.failure.message).toBe(problem);
});

it("validates direct farm commands against the saved layout before writing", () => {
	const document = documentFixture();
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
				applyWithFarmRules(document, {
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
			applyWithFarmRules(document, {
				type: "farm-objects-place",
				locationIndex: 0,
				itemId: "710",
				tiles: [{ x: dry % rules.width, y: Math.floor(dry / rules.width) }],
			}),
		),
	).toBe(true);
	expect(document).toEqual(before);
});

it("allows tree seeds and blocks grass when the placement masks differ", () => {
	const document = documentFixture();
	document.SaveGame.whichFarm = "MeadowlandsFarm";
	document.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
	// The sample mask blocks grass here while leaving tree placement valid.
	const tiles = [{ x: 63, y: 5 }];
	const command = { type: "farm-soil-edit", locationIndex: 0, tiles } as const;
	expect(
		Result.isFailure(
			applyWithFarmRules(document, {
				...command,
				action: "plant-grass",
				vegetationId: "1",
			}),
		),
	).toBe(true);
	expect(
		Result.isSuccess(
			applyWithFarmRules(document, {
				...command,
				action: "plant-tree-seed",
				vegetationId: "1",
			}),
		),
	).toBe(true);
});

it("loads the matching rules for direct soil commands after greenhouse relocation", async () => {
	const document = documentFixture();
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
	const state = { document, history: [] };
	const prepare = () =>
		Effect.runPromise(Effect.result(prepareEffect(state, command)));
	expect(Result.isFailure(await prepare())).toBe(true);
	document.SaveGame.locations = [{ ...farm, greenhouseMoved: true }];
	expect(Result.isSuccess(await prepare())).toBe(true);
});

it("keeps unrelated edits independent of rules and rejects placement before drafting on load failure", async () => {
	const document = documentFixture();
	document.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
	const state = { document, history: [] };
	const before = structuredClone(document);
	const promise = vi
		.spyOn(farmMapRulesResource, "promise", "get")
		.mockImplementation(() =>
			Promise.reject(new Error("Sample map rules unavailable")),
		);
	try {
		const renamed = await Effect.runPromise(
			prepareEffect(state, { type: "farm-name", value: "New farm" }),
		);
		expect(renamed.document.SaveGame.player.farmName).toBe("New farm");
		expect(promise).not.toHaveBeenCalled();

		const placement = await Effect.runPromise(
			Effect.result(
				prepareEffect(state, {
					type: "farm-soil-edit",
					action: "till",
					locationIndex: 0,
					tiles: [{ x: 30, y: 20 }],
				}),
			),
		);
		expect(Result.isFailure(placement) && placement.failure.message).toBe(
			"Could not load farm map rules.",
		);
		expect(document).toEqual(before);
		expect(state.history).toEqual([]);
	} finally {
		promise.mockRestore();
	}
});

it("loads seeds only for planting and leaves the draft untouched if the catalog fails", async () => {
	const document = documentFixture();
	document.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
	const state = { document, history: [] };
	const before = structuredClone(document);
	const map = { ...rulesForMap("Farm"), diggable: new Set([0]) };
	const command = {
		type: "farm-soil-edit",
		locationIndex: 0,
		tiles: [{ x: 0, y: 0 }],
	} as const;
	const promise = vi
		.spyOn(farmSeedsResource, "promise", "get")
		.mockImplementation(() =>
			Promise.reject(new Error("Seed fixture unavailable")),
		);
	try {
		// Bare tilling still works with the seed catalog unavailable.
		const tilled = await Effect.runPromise(
			prepareEffect(state, { ...command, action: "till" }, map),
		);
		expect(tilled.history).toHaveLength(1);
		expect(promise).not.toHaveBeenCalled();

		const planting = await Effect.runPromise(
			Effect.result(
				prepareEffect(
					tilled,
					{ ...command, action: "plant", seedId: "472" },
					map,
				),
			),
		);
		expect(Result.isFailure(planting) && planting.failure.message).toBe(
			"Could not load farm seeds.",
		);
		expect(tilled.history).toHaveLength(1);
		expect(document).toEqual(before);
	} finally {
		promise.mockRestore();
	}
});
