import { Result } from "effect";

import type { SaveDocument } from "./domain.ts";
import {
	buildingDestinationTiles,
	describeGroupMoveBuilding,
} from "./location-building-move.ts";
import { fenceChoices } from "./location-fences.ts";
import { flooringMaterialName } from "./location-flooring.ts";
import type { MapTile } from "./location-interaction.ts";
import type { LocationMap } from "./location-map.ts";
import {
	farmFurnitureBounds,
	type FarmOccupancy,
	farmOccupancyProblem,
	isMovableChest,
	moveObjectGeometry,
	readFarmOccupancy,
	type SavedObject,
} from "./location-placement.ts";
import { MutationError } from "./mutation-error.ts";

export interface FarmMoveMember extends MapTile {
	readonly kind: "object" | "building" | "flooring" | "furniture";
	readonly index: number;
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly doors?: readonly MapTile[] | undefined;
	readonly moveReason?: string | undefined;
	readonly allowsFlooring?: boolean;
}

export interface MoveFarmGroup {
	readonly type: "farm-group-move";
	readonly locationIndex: number;
	readonly sources: readonly Pick<
		FarmMoveMember,
		"kind" | "index" | "x" | "y"
	>[];
	readonly anchor: MapTile;
	readonly destination: MapTile;
}

/** Accept placed records whose existing state travels with their tile anchor. */
export function isMovableFarmObject(value: SavedObject) {
	if (value.$type === "$unknown" || (value.modData?.length ?? 0) > 0)
		return false;

	// Ordinary objects and machines carry their contents and processing state
	// in the record. Tappers instead rely on the tree at the source tile.
	if (
		value.$type === "StardewValley.Object" ||
		value.$type === "StardewValley.Objects.ColoredObject"
	)
		return !(
			value.bigCraftable === true &&
			(value.itemId === "105" || value.itemId === "264")
		);
	if (value.$type === "StardewValley.Torch") return true;
	if (value.$type === "StardewValley.Fence") {
		// A fence can carry a vanilla torch at its own tile. Other attachments
		// may have separate placement rules.
		return (
			(value.itemId === "325" ||
				fenceChoices.some(({ id }) => id === value.itemId)) &&
			(value.heldObject == null ||
				(value.heldObject.$type === "StardewValley.Torch" &&
					(value.heldObject.modData?.length ?? 0) === 0))
		);
	}
	return isMovableChest(value);
}

type Farm = Parameters<typeof readFarmOccupancy>[0];

/** Identify saved records involved in an area move, including unsupported members. */
export function readFarmMoveMembers(farm: Farm): FarmMoveMember[] {
	const members: FarmMoveMember[] = [];
	for (const [index, building] of (farm.buildings ?? []).entries()) {
		const marker = describeGroupMoveBuilding(building, index);
		if (marker) members.push({ ...marker, kind: "building" });
	}
	for (const [index, { key, value }] of (farm.objects ?? []).entries()) {
		if (key.X === undefined || key.Y === undefined) continue;
		const name =
			value.$type === "$unknown" ? "Unknown object" : (value.name ?? "Object");
		members.push({
			kind: "object",
			index,
			name,
			x: key.X,
			y: key.Y,
			width: 1,
			height: 1,
			moveReason: isMovableFarmObject(value)
				? undefined
				: "This object needs its current location or has unsupported saved data.",
		});
	}
	for (const [index, { key, value }] of (
		farm.terrainFeatures ?? []
	).entries()) {
		if (
			value.$type !== "StardewValley.TerrainFeatures.Flooring" ||
			key.X === undefined ||
			key.Y === undefined
		)
			continue;
		const name = flooringMaterialName(value.whichFloor);
		members.push({
			kind: "flooring",
			index,
			name: name ?? "Flooring",
			x: key.X,
			y: key.Y,
			width: 1,
			height: 1,
			moveReason:
				name === undefined || (value.modData?.length ?? 0) > 0
					? "This flooring has unsupported saved data."
					: undefined,
		});
	}
	for (const [index, item] of (farm.furniture ?? []).entries()) {
		if (!item || item.$type === "$unknown") continue;
		const bounds = farmFurnitureBounds(item);
		if (bounds)
			members.push({
				...bounds,
				kind: "furniture",
				index,
				name: item.name ?? "Furniture",
				moveReason:
					(item.modData?.length ?? 0) > 0
						? "This furniture has custom saved data."
						: undefined,
			});
	}
	return members;
}

/** Translate every saved footprint, including door approaches, by the same offset. */
export function farmMoveCells(
	members: readonly FarmMoveMember[],
	anchor: MapTile,
	destination: MapTile,
) {
	return members.flatMap((member) => {
		const point = {
			x: member.x + destination.x - anchor.x,
			y: member.y + destination.y - anchor.y,
		};
		const cells = buildingDestinationTiles(member, point);
		return cells.map((cell) => ({ ...cell, member }));
	});
}

export function farmGroupMoveProblem(
	members: readonly FarmMoveMember[],
	anchor: MapTile,
	destination: MapTile,
	occupancy: FarmOccupancy,
	map?: Pick<LocationMap, "width" | "height" | "placement" | "buildable">,
) {
	if (
		![anchor.x, anchor.y, destination.x, destination.y].every(Number.isInteger)
	)
		return "Choose a valid destination tile.";
	if (anchor.x === destination.x && anchor.y === destination.y)
		return "Choose a different destination.";
	// Exclude records by identity. Unselected objects or terrain on the same
	// source tiles still block the destination if the group slides over them.
	const unsupported = members.find((member) => member.moveReason !== undefined);
	if (unsupported) return `${unsupported.name}: ${unsupported.moveReason}`;
	const ids = new Set(members.map(({ kind, index }) => `${kind}:${index}`));
	const remaining = {
		...occupancy,
		blocked: occupancy.blocked.filter(
			({ objectIndex, buildingIndex, terrainIndex, furnitureIndex }) =>
				!ids.has(`object:${objectIndex}`) &&
				!ids.has(`building:${buildingIndex}`) &&
				!ids.has(`flooring:${terrainIndex}`) &&
				!ids.has(`furniture:${furnitureIndex}`),
		),
	};
	// Flooring is its own layer. It can move underneath objects or furniture
	// already at the destination, while other terrain and structures block it.
	const floorOccupancy = {
		...remaining,
		blocked: remaining.blocked.filter(
			({ objectIndex, furnitureIndex }) =>
				objectIndex === undefined && furnitureIndex === undefined,
		),
	};
	const claimed = new Map<
		string,
		{ solid: boolean; door: boolean; floor: boolean; building: boolean }
	>();
	for (const cell of farmMoveCells(members, anchor, destination)) {
		const { x, y, door, member } = cell;
		const label = door ? `${member.name} door approach` : member.name;
		if (
			!Number.isInteger(x) ||
			!Number.isInteger(y) ||
			x < 0 ||
			y < 0 ||
			x >= (map?.width ?? 110) ||
			y >= (map?.height ?? 110)
		)
			return `${label} must fit on the farm.`;
		const buildingTile = member.kind === "building" && !door;
		if (
			map &&
			!(buildingTile ? map.buildable : map.placement).has(y * map.width + x)
		)
			return `${label} at (${x}, ${y}) is blocked by the farm map.`;
		const floor = member.kind === "flooring";
		const problem = farmOccupancyProblem(
			floor ? floorOccupancy : remaining,
			cell,
			undefined,
			!floor && (!buildingTile || member.allowsFlooring === true),
		);
		if (problem !== undefined) return `${label}: ${problem}`;

		// Open door approaches may share paths or another approach. Buildings
		// and flooring still use the same collision rule as separate moves.
		const key = `${x},${y}`;
		const prior = claimed.get(key) ?? {
			solid: false,
			door: false,
			floor: false,
			building: false,
		};
		const blocksFloor = buildingTile && member.allowsFlooring !== true;
		if (
			floor
				? prior.floor || prior.building
				: prior.solid || (!door && prior.door) || (blocksFloor && prior.floor)
		)
			return `${label} overlaps the moving group at (${x}, ${y}).`;
		claimed.set(key, {
			solid: prior.solid || (!floor && !door),
			floor: prior.floor || floor,
			door: prior.door || door,
			building: prior.building || blocksFloor,
		});
	}
	return undefined;
}

export function applyFarmGroupMove(
	document: SaveDocument,
	action: MoveFarmGroup,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		action.sources.length === 0
	)
		return Result.fail(new MutationError("No supported farm records to move."));
	const available = new Map(
		readFarmMoveMembers(farm).map((member) => [
			`${member.kind}:${member.index}`,
			member,
		]),
	);
	const members: FarmMoveMember[] = [];
	for (const source of action.sources) {
		const key = `${source.kind}:${source.index}`;
		const member = available.get(key);
		if (!member || member.x !== source.x || member.y !== source.y)
			return Result.fail(
				new MutationError("A selected record is no longer available to move."),
			);
		available.delete(key);
		members.push(member);
	}
	const problem = farmGroupMoveProblem(
		members,
		action.anchor,
		action.destination,
		readFarmOccupancy(farm),
	);
	if (problem !== undefined) return Result.fail(new MutationError(problem));

	// The group is fully validated before any write. Updating anchors in place
	// preserves storage ownership, building interiors and each record's index.
	const { anchor } = action;
	for (const member of members) {
		const target = {
			x: member.x + action.destination.x - anchor.x,
			y: member.y + action.destination.y - anchor.y,
		};
		if (member.kind === "building") {
			const building = farm.buildings?.[member.index];
			if (building && building.$type !== "$unknown") {
				building.tileX = target.x;
				building.tileY = target.y;
			}
		} else if (member.kind === "object") {
			const entry = farm.objects?.[member.index];
			if (entry) moveObjectGeometry(entry, target);
		} else if (member.kind === "flooring") {
			const entry = farm.terrainFeatures?.[member.index];
			if (entry) entry.key = { ...entry.key, X: target.x, Y: target.y };
		} else {
			const item = farm.furniture?.[member.index];
			const box =
				item && item.$type !== "$unknown" ? item.boundingBox : undefined;
			if (
				item &&
				item.$type !== "$unknown" &&
				box?.X !== undefined &&
				box.Y !== undefined
			) {
				const dx = target.x - member.x;
				const dy = target.y - member.y;
				// Translate the saved pixel rectangle without changing its rotation,
				// dimensions or the item's offset within its anchor tile.
				const x = box.X + dx * 64;
				const y = box.Y + dy * 64;
				item.boundingBox = {
					...box,
					X: x,
					Y: y,
					Location: { ...box.Location, X: x, Y: y },
				};
				item.tileLocation = {
					...item.tileLocation,
					X: (item.tileLocation?.X ?? member.x) + dx,
					Y: (item.tileLocation?.Y ?? member.y) + dy,
				};
			}
		}
	}
	return Result.succeed({
		label: `Move ${members.length} farm ${members.length === 1 ? "record" : "records"}`,
		review: "standalone" as const,
	});
}
