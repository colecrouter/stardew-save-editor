import { Result } from "effect";

import type { SaveDocument } from "./domain.ts";
import type { MapTile } from "./location-interaction.ts";
import type { LocationMap } from "./location-map.ts";
import {
	farmMapAllowsPlacement,
	type FarmOccupancy,
	farmOccupancyProblem,
	readFarmOccupancy,
} from "./location-placement.ts";
import type { TileArea } from "./location-removal.ts";
import { MutationError } from "./mutation-error.ts";

// These outdoor seats use the base Furniture constructor and the vanilla
// furniture sheet. Benches share the same geometry and rotate their footprint.
export const farmFurnitureChoices = [
	{ id: "0", name: "Oak Chair", type: 0, price: 350 },
	{ id: "3", name: "Walnut Chair", type: 0, price: 350 },
	{ id: "6", name: "Birch Chair", type: 0, price: 350 },
	{ id: "9", name: "Mahogany Chair", type: 0, price: 1000 },
	{ id: "192", name: "Oak Bench", type: 1, price: 750 },
	{ id: "197", name: "Walnut Bench", type: 1, price: 750 },
	{ id: "202", name: "Birch Bench", type: 1, price: 750 },
	{ id: "207", name: "Mahogany Bench", type: 1, price: 2000 },
	{ id: "212", name: "Modern Bench", type: 1, price: 2000 },
] as const;

type FurnitureChoice = (typeof farmFurnitureChoices)[number];

function furnitureGeometry(choice: FurnitureChoice, rotation: number) {
	const index = Number(choice.id);
	const x = (index % 32) * 16;
	const y = Math.floor(index / 32) * 16;
	const baseWidth = choice.type === 1 ? 2 : 1;
	const side = rotation % 2 === 1;
	// Each seat has front, side and back art. Rotation 3 mirrors the
	// side art. A bench's side frame is taller than its front frame.
	const sourceX =
		x + (rotation === 2 ? baseWidth + 1 : side ? baseWidth : 0) * 16;
	const rect = (X: number, Y: number, Width: number, Height: number) => ({
		X,
		Y,
		Width,
		Height,
		Location: { X, Y },
	});
	return {
		rect,
		baseWidth,
		width: side ? 1 : baseWidth,
		height: side ? baseWidth : 1,
		defaultSourceRect: rect(x, y, baseWidth * 16, 32),
		sourceRect: rect(
			sourceX,
			y,
			(side ? 1 : baseWidth) * 16,
			side ? (baseWidth + 1) * 16 : 32,
		),
	};
}

/** The preview and saved furniture share the same frame and overhang. */
export function farmFurnitureFrame(choice: FurnitureChoice, rotation: number) {
	const { sourceRect, height } = furnitureGeometry(choice, rotation);
	return {
		sourceX: sourceRect.X,
		sourceY: sourceRect.Y,
		width: sourceRect.Width,
		height: sourceRect.Height,
		offsetX: 0,
		offsetY: height - sourceRect.Height / 16,
		flipped: rotation === 3,
	};
}

function furnitureFootprint(anchor: MapTile, width: number, height: number) {
	return Array.from({ length: width * height }, (_, index) => ({
		x: anchor.x + (index % width),
		y: anchor.y + Math.floor(index / width),
	}));
}

export function previewFarmFurniture(
	map: Pick<LocationMap, "width" | "height" | "placement">,
	occupancy: FarmOccupancy,
	scope: TileArea,
	choice: FurnitureChoice,
	rotation: number,
) {
	// One piece uses the selection's top-left tile as its placement anchor.
	const anchor = { x: scope.left, y: scope.top };
	const { width, height } = furnitureGeometry(choice, rotation);
	const tiles = furnitureFootprint(anchor, width, height);
	for (const tile of tiles) {
		if (
			tile.x < 0 ||
			tile.y < 0 ||
			tile.x >= map.width ||
			tile.y >= map.height ||
			!farmMapAllowsPlacement(map, tile)
		)
			return { anchor, tiles, problem: "The map blocks this footprint." };
		const problem = farmOccupancyProblem(occupancy, tile, undefined, true);
		if (problem !== undefined) return { anchor, tiles, problem };
	}
	return { anchor, tiles, problem: undefined };
}

export interface PlaceFarmFurniture {
	readonly type: "farm-furniture-place";
	readonly locationIndex: number;
	readonly itemId: string;
	readonly rotation: number;
	readonly anchor: MapTile;
}

export function applyFarmFurniture(
	document: SaveDocument,
	edit: PlaceFarmFurniture,
) {
	const farm = document.SaveGame.locations?.[edit.locationIndex];
	const choice = farmFurnitureChoices.find(({ id }) => id === edit.itemId);
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		!choice ||
		!Number.isInteger(edit.rotation) ||
		edit.rotation < 0 ||
		edit.rotation > 3
	)
		return Result.fail(new MutationError("No eligible furniture placement."));

	const { x, y } = edit.anchor;
	const { rect, baseWidth, width, height, sourceRect, defaultSourceRect } =
		furnitureGeometry(choice, edit.rotation);
	// The map preview owns static scenery checks. Recheck saved occupancy
	// across the exact rotated footprint before writing the furniture list.
	const occupancy = readFarmOccupancy(farm);
	for (const tile of furnitureFootprint(edit.anchor, width, height)) {
		if (
			![tile.x, tile.y].every(
				(value) => Number.isInteger(value) && value >= 0 && value < 110,
			)
		)
			return Result.fail(new MutationError("Invalid furniture footprint."));
		const problem = farmOccupancyProblem(occupancy, tile, undefined, true);
		if (problem !== undefined) return Result.fail(new MutationError(problem));
	}

	(farm.furniture ??= []).push({
		$type: "StardewValley.Objects.Furniture",
		itemId: choice.id,
		name: choice.name,
		price: choice.price,
		stack: 1,
		furniture_type: choice.type,
		rotations: 4,
		currentRotation: edit.rotation,
		flipped: edit.rotation === 3,
		parentSheetIndex: Number(choice.id),
		tileLocation: { X: x, Y: y },
		defaultBoundingBox: rect(x * 64, y * 64, baseWidth * 64, 64),
		boundingBox: rect(x * 64, y * 64, width * 64, height * 64),
		defaultSourceRect,
		sourceRect,
	});
	return Result.succeed({
		label: `Place ${choice.name}`,
		review: "standalone" as const,
	});
}
