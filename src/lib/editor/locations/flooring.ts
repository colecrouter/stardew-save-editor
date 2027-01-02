import { Result } from "effect";

import { ResourceRequest } from "$lib/shared/resource-request.ts";

import type { SaveDocument } from "../session/domain.ts";
import type { MapTile } from "./interaction.ts";
import { mapEdit } from "./map-review.ts";
import { farmMapContains, type FarmMapRules } from "./map-rules.ts";
import type { LocationMap } from "./map.ts";
import {
	type FarmOccupancy,
	farmOccupancyProblem,
	indexFarmOccupancy,
	readFarmOccupancy,
} from "./placement.ts";
import { issue, locationError } from "./problems.ts";
import type { TileArea } from "./removal.ts";
import type { TerrainMarker } from "./terrain.ts";
import { fruitSaplingClearance } from "./tree-spacing.ts";

// Swatch rectangles share the same extractor version as the flooring atlas.
export const floorSwatchesResource = new ResourceRequest(async () => {
	const { default: corners } = await import("$resources/floor-swatches");
	return new Map(Object.entries(corners));
});

// Vanilla FloorsAndPaths IDs, named by their corresponding Objects items.
export const flooringMaterials = [
	{ id: "0", name: "Wood Floor" },
	{ id: "1", name: "Stone Floor" },
	{ id: "2", name: "Weathered Floor" },
	{ id: "3", name: "Crystal Floor" },
	{ id: "4", name: "Straw Floor" },
	{ id: "5", name: "Gravel Path" },
	{ id: "6", name: "Wood Path" },
	{ id: "7", name: "Crystal Path" },
	{ id: "8", name: "Cobblestone Path" },
	{ id: "9", name: "Stepping Stone Path" },
	{ id: "10", name: "Brick Floor" },
	{ id: "11", name: "Rustic Plank Floor" },
	{ id: "12", name: "Stone Walkway Floor" },
] as const;
const names: ReadonlyMap<string, string> = new Map(
	flooringMaterials.map(({ id, name }) => [id, name]),
);

export type FlooringFillMode = "area" | "perimeter";

export type FlooringPlacementMode =
	| { readonly kind: "empty" }
	| { readonly kind: "overwrite" }
	| { readonly kind: "replace"; readonly from: readonly string[] };

export interface FlooringPlacementTile extends MapTile {
	/** The expected material on a replacement tile. Additions omit it. */
	readonly previous?: string;
}

export interface PlaceFarmFlooring {
	readonly type: "farm-flooring-place";
	readonly locationIndex: number;
	readonly material: string;
	/** Exact editable tiles displayed in the preview at the expected revision. */
	readonly tiles: readonly FlooringPlacementTile[];
}

function inPattern(
	x: number,
	y: number,
	bounds: TileArea,
	mode: FlooringFillMode,
) {
	return (
		mode === "area" ||
		x === bounds.left ||
		x === bounds.right ||
		y === bounds.top ||
		y === bounds.bottom
	);
}

/** Resolve a saved material ID to its vanilla display name when available. */
export function flooringMaterialName(id: string | undefined) {
	return id === undefined ? undefined : names.get(id);
}

/** A vanilla material can be edited only when its record has no custom payload. */
export function editableFlooringMaterial(value: {
	whichFloor?: string | undefined;
	modData?: readonly unknown[] | null | undefined;
}) {
	const material = value.whichFloor;
	return material !== undefined &&
		names.has(material) &&
		(value.modData?.length ?? 0) === 0
		? material
		: undefined;
}

/** Include protected floors so their tiles cannot be treated as empty. */
function flooringInScope(
	terrain: readonly TerrainMarker[],
	scope: TileArea,
	pattern: FlooringFillMode,
) {
	return terrain.filter(
		({ kind, x, y }) =>
			kind === "flooring" &&
			x >= scope.left &&
			x <= scope.right &&
			y >= scope.top &&
			y <= scope.bottom &&
			inPattern(x, y, scope, pattern),
	);
}

/** Count each selectable source material within the current scope. */
export function flooringSourceChoices(
	terrain: readonly TerrainMarker[],
	scope: TileArea,
	pattern: FlooringFillMode,
) {
	return flooringMaterialChoices(
		flooringInScope(terrain, scope, pattern).map(
			({ editableFlooring }) => editableFlooring,
		),
	);
}

/** Turn saved material IDs into a stable palette with counts. */
export function flooringMaterialChoices(
	materials: readonly (string | undefined)[],
) {
	const counts = new Map<string, number>();
	for (const material of materials) {
		if (material !== undefined)
			counts.set(material, (counts.get(material) ?? 0) + 1);
	}
	// Keep catalog order stable as the selection grows or shrinks.
	return flooringMaterials.flatMap((material) => {
		const count = counts.get(material.id);
		return count === undefined ? [] : [{ ...material, count }];
	});
}

/**
 * Enumerate a pattern against the map bounds without shifting its border.
 * @yields In-bounds tiles in row order.
 */
export function* placementPatternTiles(
	map: Pick<LocationMap, "width" | "height">,
	scope: TileArea,
	pattern: FlooringFillMode,
) {
	for (
		let y = Math.max(0, scope.top);
		y <= Math.min(map.height - 1, scope.bottom);
		y++
	)
		for (
			let x = Math.max(0, scope.left);
			x <= Math.min(map.width - 1, scope.right);
			x++
		)
			if (inPattern(x, y, scope, pattern)) yield { x, y };
}

/** Paths can share the object and furniture layers. Keep terrain, structures,
 * existing flooring, and incomplete occupancy visible to destination checks.
 * Walkable flooring can also share an entrance approach. */
export function flooringOccupancy(occupancy: FarmOccupancy): FarmOccupancy {
	return {
		...occupancy,
		blocked: occupancy.blocked.filter(
			({ objectIndex, furnitureIndex, doorApproach }) =>
				objectIndex === undefined &&
				furnitureIndex === undefined &&
				doorApproach !== true,
		),
	};
}

/** Additions reserve new growth space. Replacements keep an existing slot. */
function flooringDestinationCheck(
	map: Pick<LocationMap, "width" | "height" | "placement">,
	occupancy: FarmOccupancy,
) {
	const occupancyAt = indexFarmOccupancy(flooringOccupancy(occupancy), map);
	const saplingProblem = fruitSaplingClearance(occupancy);
	return (tile: MapTile, replace: boolean) => {
		if (!replace && !map.placement.has(tile.y * map.width + tile.x))
			return issue("floorMap");
		return (
			farmOccupancyProblem(occupancyAt(tile), tile, replace) ??
			(replace ? undefined : saplingProblem(tile))
		);
	};
}

/** Preview additions and replacements together, using one placement pattern. */
export function planFlooringPlacement(
	map: Pick<LocationMap, "width" | "height" | "placement">,
	occupancy: FarmOccupancy,
	terrain: readonly TerrainMarker[],
	scope: TileArea,
	material: string,
	mode: FlooringPlacementMode,
	pattern: FlooringFillMode = "area",
) {
	const tiles: FlooringPlacementTile[] = [];
	let blocked = 0;
	if (
		!names.has(material) ||
		occupancy.incomplete ||
		(mode.kind === "replace" && mode.from.length === 0)
	)
		return { tiles, blocked };

	const flooring = new Map(
		flooringInScope(terrain, scope, pattern).map((tile) => [
			`${tile.x},${tile.y}`,
			tile,
		]),
	);

	const checkDestination = flooringDestinationCheck(map, occupancy);
	for (const { x, y } of placementPatternTiles(map, scope, pattern)) {
		const floor = flooring.get(`${x},${y}`);
		const previous = floor?.material;
		// A source filter limits Replace only to matching floors. The
		// destination material already in place needs no edit in any mode.
		if (
			(mode.kind === "replace" &&
				(previous === undefined || !mode.from.includes(previous))) ||
			previous === material
		)
			continue;
		const replace =
			floor?.editableFlooring !== undefined && mode.kind !== "empty";
		// The destination check handles both new terrain and an occupied slot.
		// An existing protected floor must never be treated as an addition.
		if (
			(floor !== undefined && !replace) ||
			checkDestination({ x, y }, replace) !== undefined
		) {
			blocked++;
			continue;
		}
		tiles.push(replace ? { x, y, previous: floor.editableFlooring } : { x, y });
	}
	return { tiles, blocked };
}

export function applyFarmFlooringPlacement(
	document: SaveDocument,
	action: PlaceFarmFlooring,
	map?: FarmMapRules,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm")
		return Result.fail(locationError(issue("farmGone")));
	if (!map || !names.has(action.material) || action.tiles.length === 0)
		return Result.fail(locationError(issue("noFloor")));

	const checkDestination = flooringDestinationCheck(
		map,
		readFarmOccupancy(farm),
	);
	const savedTiles = new Map(
		(farm.terrainFeatures ?? []).map(({ key, value }) => [
			`${key.X},${key.Y}`,
			value,
		]),
	);
	const keys = new Set<string>();
	// Recheck all targets before writing. An occupied addition or changed
	// replacement rejects the entire edit instead of applying only part of it.
	for (const tile of action.tiles) {
		const key = `${tile.x},${tile.y}`;
		if (!farmMapContains(map, tile) || keys.has(key))
			return Result.fail(locationError(issue("invalidFloor")));
		const existing = savedTiles.get(key);
		const replace = tile.previous !== undefined;
		if (
			replace
				? tile.previous === action.material ||
					existing?.$type !== "StardewValley.TerrainFeatures.Flooring" ||
					editableFlooringMaterial(existing) !== tile.previous
				: existing !== undefined
		)
			return Result.fail(locationError(issue("floorChanged")));
		const problem = checkDestination(tile, replace);
		if (problem !== undefined) return Result.fail(locationError(problem));
		keys.add(key);
	}

	// Update existing records in place to preserve their variants and metadata.
	// Only additions create a dictionary entry and start with the default variant.
	const terrain = (farm.terrainFeatures ??= []);
	for (const { x, y } of action.tiles) {
		const existing = savedTiles.get(`${x},${y}`);
		if (existing?.$type === "StardewValley.TerrainFeatures.Flooring")
			existing.whichFloor = action.material;
		else
			terrain.push({
				key: { X: x, Y: y },
				value: {
					$type: "StardewValley.TerrainFeatures.Flooring",
					whichFloor: action.material,
					whichView: 0,
				},
			});
	}
	return Result.succeed({
		label: `Place flooring on ${action.tiles.length} ${action.tiles.length === 1 ? "tile" : "tiles"}`,
		description: mapEdit("flooring", action.tiles.length),
		review: "standalone" as const,
	});
}
