import { Result } from "effect";

import type { SaveDocument } from "./domain.ts";
import { placementPatternTiles } from "./location-flooring.ts";
import type { MapTile } from "./location-interaction.ts";
import type { LocationMap } from "./location-map.ts";
import {
	type FarmOccupancy,
	farmOccupancyProblem,
	readFarmOccupancy,
} from "./location-placement.ts";
import type { TileArea } from "./location-removal.ts";
import type { TerrainMarker } from "./location-terrain.ts";
import { MutationError } from "./mutation-error.ts";

export const soilActions = [
	{ id: "till", label: "Till" },
	{ id: "water", label: "Water" },
	{ id: "untill", label: "Untill" },
] as const;
type SoilAction = (typeof soilActions)[number]["id"];
type Farm = Parameters<typeof readFarmOccupancy>[0];
type Soil = Extract<
	NonNullable<Farm["terrainFeatures"]>[number]["value"],
	{ $type: "StardewValley.TerrainFeatures.HoeDirt" }
>;

export interface SoilState {
	readonly moisture: number;
	readonly planted: boolean;
	readonly fertilized: boolean;
	readonly custom: boolean;
}

/** Normalize older dry-soil records and Stardew's empty fertilizer ID. */
export function readSoilState(soil: Soil): SoilState {
	const fertilizer = soil.fertilizer?.trim() ?? "";
	return {
		moisture: soil.state ?? 0,
		planted: soil.crop != null,
		fertilized: fertilizer !== "" && fertilizer !== "0",
		custom: (soil.modData?.length ?? 0) > 0,
	};
}

function soilEditProblem(action: SoilAction, soil: SoilState | undefined) {
	// Till is additive. Water and Untill only operate on ordinary saved soil.
	if (action === "till") return soil ? "Already tilled" : undefined;
	if (!soil) return "No tilled soil";
	if (soil.custom || (soil.moisture !== 0 && soil.moisture !== 1))
		return "Special or custom soil";
	if (action === "water")
		return soil.moisture === 1 ? "Already watered" : undefined;
	if (soil.planted) return "Planted soil";
	if (soil.fertilized) return "Fertilized soil";
	return undefined;
}

export function planFarmSoilEdit(
	map: Pick<LocationMap, "width" | "height" | "diggable">,
	occupancy: FarmOccupancy,
	terrain: readonly TerrainMarker[],
	scope: TileArea | "farm",
	action: SoilAction,
) {
	const tiles: MapTile[] = [];
	const skipped = new Map<string, number>();
	const soil = new Map(
		terrain.flatMap((marker) =>
			marker.soil ? [[`${marker.x},${marker.y}`, marker.soil] as const] : [],
		),
	);
	for (const tile of placementPatternTiles(map, scope, "area")) {
		let reason = soilEditProblem(action, soil.get(`${tile.x},${tile.y}`));
		// Watering and untilling operate on existing records regardless of the
		// base map property. Tilling also checks static ground and all occupancy.
		if (action === "till" && reason === undefined) {
			if (!map.diggable.has(tile.y * map.width + tile.x))
				reason = "Ground cannot be tilled";
			else if (occupancy.incomplete)
				reason = "Some saved footprints are unknown";
			else if (farmOccupancyProblem(occupancy, tile) !== undefined)
				reason = "Occupied ground";
		}
		if (reason === undefined) tiles.push(tile);
		else skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
	}
	return { tiles, skipped };
}

export interface EditFarmSoil {
	readonly type: "farm-soil-edit";
	readonly locationIndex: number;
	readonly action: SoilAction;
	readonly tiles: readonly MapTile[];
}

export function applyFarmSoilEdit(document: SaveDocument, edit: EditFarmSoil) {
	const farm = document.SaveGame.locations?.[edit.locationIndex];
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		edit.tiles.length === 0
	)
		return Result.fail(new MutationError("No eligible soil edit."));

	// Validate saved state for the full preview before writing. The editor
	// command binds the preview's static map and selection to its revision.
	const entries = farm.terrainFeatures ?? [];
	const soil = new Map<string, { value: Soil; index: number }>();
	for (const [index, { key, value }] of entries.entries())
		if (value.$type === "StardewValley.TerrainFeatures.HoeDirt")
			soil.set(`${key.X},${key.Y}`, { value, index });
	const occupancy =
		edit.action === "till" ? readFarmOccupancy(farm) : undefined;
	const seen = new Set<string>();
	const removals = new Set<number>();
	const watering: Soil[] = [];
	for (const tile of edit.tiles) {
		const key = `${tile.x},${tile.y}`;
		if (
			![tile.x, tile.y].every(
				(value) => Number.isInteger(value) && value >= 0 && value < 110,
			) ||
			seen.has(key)
		)
			return Result.fail(
				new MutationError("The soil preview contains an invalid tile."),
			);
		const entry = soil.get(key);
		const reason = soilEditProblem(
			edit.action,
			entry && readSoilState(entry.value),
		);
		if (reason !== undefined) return Result.fail(new MutationError(reason));
		const blocked = occupancy && farmOccupancyProblem(occupancy, tile);
		if (blocked !== undefined) return Result.fail(new MutationError(blocked));
		if (entry) {
			if (edit.action === "water") watering.push(entry.value);
			else removals.add(entry.index);
		}
		seen.add(key);
	}

	// Tilling adds bare, dry soil. Water changes only moisture, and Untill
	// removes only the validated records, leaving all other terrain intact.
	if (edit.action === "till") {
		farm.terrainFeatures = entries;
		for (const { x, y } of edit.tiles)
			entries.push({
				key: { X: x, Y: y },
				value: { $type: "StardewValley.TerrainFeatures.HoeDirt", state: 0 },
			});
	} else if (edit.action === "water") {
		for (const value of watering) value.state = 1;
	} else {
		farm.terrainFeatures = entries.filter((_, index) => !removals.has(index));
	}
	const label =
		soilActions.find(({ id }) => id === edit.action)?.label ?? "Edit soil";
	return Result.succeed({
		label: `${label} ${edit.tiles.length} tiles`,
		review: "standalone" as const,
	});
}
