import { Result } from "effect";

import type { T_Microsoft_Xna_Framework_Rectangle as Rectangle } from "../../../../generated/save-format/save.ts";
import { inventoryContainers } from "../inventory/inventory-containers.ts";
import type { InventoryIdentityState } from "../inventory/inventory-transition.ts";
import type { SaveDocument } from "../session/domain.ts";
import { buildingDestinationTiles } from "./building-move.ts";
import { flooringOccupancy } from "./flooring.ts";
import type { MapTile } from "./interaction.ts";
import { mapEdit } from "./map-review.ts";
import type { FarmMapRules } from "./map-rules.ts";
import type { LocationMap } from "./map.ts";
import { isFarmTapper } from "./object-transfer.ts";
import { hasIndependentOwnedState } from "./owned-state.ts";
import {
	bushWidth,
	farmFurnitureBounds,
	farmMapAllowsPlacement,
	farmMapAllowsSprinkler,
	type FarmOccupancy,
	farmOccupancyProblem,
	farmRectangleTiles,
	indexFarmOccupancy,
	isYoungFruitTree,
	readFarmOccupancy,
} from "./placement.ts";
import {
	growthProblem,
	issue,
	locationError,
	type LocationProblem,
	memberSubject,
	namedProblem,
	problemIndex,
} from "./problems.ts";
import {
	isVanillaFruitTree,
	isVanillaGiantCrop,
	type TileArea,
	vanillaWildTreeIds,
} from "./removal.ts";
import { readSoilState } from "./soil.ts";
import type { TerrainMarker } from "./terrain.ts";
import {
	buildingTransferPolicy,
	objectTransferPolicy,
	terrainTransferPolicy,
} from "./transfer-policies.ts";
import {
	fruitGrowthOccupancy,
	fruitSaplingClearance,
	fruitTreeNeighbors,
	fruitTreeSpacingProblem,
	matureTreeTiles,
	matureWildTreeSpacingProblem,
} from "./tree-spacing.ts";

/** Preserve dimensions and offsets while keeping the serialized Location mirror aligned. */
function translateFurnitureBox(box: Rectangle, dx: number, dy: number) {
	if (box.X === undefined || box.Y === undefined) return box;
	const x = box.X + dx * 64;
	const y = box.Y + dy * 64;
	return { ...box, X: x, Y: y, Location: { ...box.Location, X: x, Y: y } };
}

export interface FarmMoveMember extends MapTile {
	readonly kind:
		| "object"
		| "building"
		| "flooring"
		| "soil"
		| "tree"
		| "terrain"
		| "large-terrain"
		| "clump"
		| "furniture";
	readonly index: number;
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly doors?: readonly MapTile[] | undefined;
	readonly moveReason?: LocationProblem | undefined;
	readonly allowsFlooring?: boolean;
	readonly bareSoil?: boolean;
	readonly grass?: boolean;
	readonly sprinkler?: boolean;
	readonly sharedStorage?: boolean;
	readonly giantCrop?: boolean;
	readonly companion?: { kind: "object" | "tree"; index: number };
	readonly matureWildTree?: true;
	readonly fruitTree?: "young" | "mature";
	readonly copyable?: boolean;
}

export type FarmGroupOperation = "move" | "copy";

export type EditFarmGroup = (
	| { readonly type: "farm-group-move" }
	| { readonly type: "farm-group-copy" }
) & {
	readonly locationIndex: number;
	readonly sources: readonly Pick<
		FarmMoveMember,
		"kind" | "index" | "x" | "y"
	>[];
	readonly anchor: MapTile;
	readonly destination: MapTile;
};

type Farm = Parameters<typeof readFarmOccupancy>[0];

/** Identify saved records involved in an area move, including unsupported members. */
type GroundFeature = NonNullable<Farm["terrainFeatures"]>[number]["value"];
const vanillaClumpSprites = new Set([
	148, 600, 602, 622, 672, 752, 754, 756, 758,
]);
/** Match vanilla terrain records while retaining their saved collision dimensions. */
function groundMoveMember(
	value: GroundFeature,
	kind: "terrain" | "large-terrain" | "clump",
	index: number,
	x: number | undefined,
	y: number | undefined,
): FarmMoveMember | undefined {
	if (x === undefined || y === undefined) return undefined;
	let name: string;
	let width = 1;
	let height = 1;
	let known: boolean;
	const giant = value.$type === "StardewValley.TerrainFeatures.GiantCrop";
	const grass = value.$type === "StardewValley.TerrainFeatures.Grass";
	if (grass) {
		name = "Grass";
		const type = value.grassType ?? 1;
		known = Number.isInteger(type) && type >= 1 && type <= 7;
	} else if (value.$type === "StardewValley.TerrainFeatures.Bush") {
		name = "Bush";
		width = bushWidth(value.size);
		known = width < 4 && value.inPot !== true && value.townBush !== true;
	} else if (
		giant ||
		value.$type === "StardewValley.TerrainFeatures.ResourceClump"
	) {
		if (
			value.width === undefined ||
			value.height === undefined ||
			![value.width, value.height].every(
				(size) => Number.isInteger(size) && size > 0 && size <= 110,
			)
		)
			return undefined;
		width = value.width;
		height = value.height;
		name = giant ? "Giant crop" : "Large obstacle";
		known = giant
			? isVanillaGiantCrop(value)
			: (value.textureName == null || value.textureName === "") &&
				value.parentSheetIndex !== undefined &&
				vanillaClumpSprites.has(value.parentSheetIndex);
	} else {
		return undefined;
	}
	const supported = known && hasIndependentOwnedState(value);
	return {
		kind,
		index,
		x,
		y,
		name,
		width,
		height,
		...(grass ? { grass: true } : {}),
		...(giant ? { giantCrop: true } : {}),
		copyable: supported,
		moveReason: supported ? undefined : issue("terrainData"),
	};
}

export function readFarmMoveMembers(farm: Farm): FarmMoveMember[] {
	const members: FarmMoveMember[] = [];
	for (const [index, building] of (farm.buildings ?? []).entries()) {
		// Policies expose plain descriptions so the inspector never receives save writers.
		if (!building) continue;
		const member = buildingTransferPolicy(building).describe(building, index);
		if (member) members.push(member);
	}
	// Resolve tapper/tree dependencies by their shared dictionary coordinate.
	// Both records still have separate identities and must be in the command.
	const tapperAt = new Map<string, number>();
	const tappedTreeAt = new Map<string, number>();
	for (const [index, { key, value }] of (farm.objects ?? []).entries())
		if (isFarmTapper(value)) tapperAt.set(`${key.X},${key.Y}`, index);
	for (const [index, { key, value }] of (farm.terrainFeatures ?? []).entries())
		if (
			value.$type === "StardewValley.TerrainFeatures.Tree" &&
			value.tapped === true
		)
			tappedTreeAt.set(`${key.X},${key.Y}`, index);
	for (const [index, entry] of (farm.objects ?? []).entries()) {
		const member = objectTransferPolicy(entry).describe(
			entry,
			index,
			tappedTreeAt,
		);
		if (member) members.push(member);
	}
	// Keyed terrain gets its anchor from the dictionary. Soil and trees carry
	// growth state that affects transfer; other features use their footprint
	// or a registered terrain policy.
	for (const [index, entry] of (farm.terrainFeatures ?? []).entries()) {
		const { key, value } = entry;
		if (key.X === undefined || key.Y === undefined) continue;
		if (value.$type === "StardewValley.TerrainFeatures.HoeDirt") {
			// A crop belongs to its soil record and follows that record wherever
			// it goes. Special soil or custom payloads can depend on this tile.
			const soil = readSoilState(value);
			const supported =
				(soil.moisture === 0 || soil.moisture === 1) &&
				hasIndependentOwnedState(value);
			members.push({
				kind: "soil",
				index,
				name: soil.planted ? "Planted soil" : "Tilled soil",
				bareSoil: !soil.planted,
				x: key.X,
				y: key.Y,
				width: 1,
				height: 1,
				copyable: supported,
				moveReason: supported ? undefined : issue("soilData"),
			});
			continue;
		}
		if (
			value.$type === "StardewValley.TerrainFeatures.Tree" ||
			value.$type === "StardewValley.TerrainFeatures.FruitTree"
		) {
			const fruit = value.$type === "StardewValley.TerrainFeatures.FruitTree";
			const tapper = tapperAt.get(`${key.X},${key.Y}`);
			const known = fruit
				? isVanillaFruitTree(value)
				: value.treeType !== undefined &&
					vanillaWildTreeIds.has(value.treeType);
			const supported =
				known &&
				hasIndependentOwnedState(value) &&
				(fruit
					? value.greenHouseTileTree !== true
					: value.isTemporaryGreenRainTree !== true &&
						(value.tapped === true) === (tapper !== undefined));
			members.push({
				kind: "tree",
				index,
				name: fruit
					? "Fruit tree"
					: tapper !== undefined
						? "Tapped tree"
						: "Wild tree",
				x: key.X,
				y: key.Y,
				width: 1,
				height: 1,
				copyable: supported,
				moveReason: supported ? undefined : issue("treeData"),
				...(fruit
					? {
							fruitTree: isYoungFruitTree(value)
								? ("young" as const)
								: ("mature" as const),
						}
					: (value.growthStage ?? 0) >= 5
						? { matureWildTree: true }
						: {}),
				...(!fruit && tapper !== undefined
					? { companion: { kind: "object" as const, index: tapper } }
					: {}),
			});
			continue;
		}
		const ground = groundMoveMember(value, "terrain", index, key.X, key.Y);
		if (ground) members.push(ground);
		const member = terrainTransferPolicy(entry)?.describe(entry, index);
		if (member) members.push(member);
	}
	// The standalone terrain lists store positions on the records themselves.
	// Keep each list's index so Apply can write back to the original collection.
	for (const [index, clump] of (farm.resourceClumps ?? []).entries()) {
		if (!clump || clump.$type === "$unknown") continue;
		const member = groundMoveMember(
			clump,
			"clump",
			index,
			clump.tile?.X,
			clump.tile?.Y,
		);
		if (member) members.push(member);
	}
	for (const [index, bush] of (farm.largeTerrainFeatures ?? []).entries()) {
		if (!bush || bush.$type === "$unknown") continue;
		const member = groundMoveMember(
			bush,
			"large-terrain",
			index,
			bush.tilePosition?.X,
			bush.tilePosition?.Y,
		);
		if (member) members.push(member);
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
				// Furniture contents belong to the fixture. Beds are held back
				// because sleeping arrangements can refer to their placement.
				copyable:
					item.$type !== "StardewValley.Objects.BedFurniture" &&
					hasIndependentOwnedState(item),
				moveReason:
					(item.modData?.length ?? 0) > 0 ? issue("furnitureData") : undefined,
			});
	}
	return members;
}

/** Account for the selection before a destination is chosen. */
export function summarizeFarmGroupSelection(
	scope: TileArea,
	members: readonly FarmMoveMember[],
	terrain: readonly TerrainMarker[],
	occupancyIncomplete: boolean,
) {
	// A touched footprint participates as a whole, even if its anchor is outside
	// the selection. Terrain uses the same bounds as the map's terrain markers.
	const touches = ({
		x,
		y,
		width,
		height,
	}: MapTile & { width: number; height: number }) =>
		x <= scope.right &&
		x + width - 1 >= scope.left &&
		y <= scope.bottom &&
		y + height - 1 >= scope.top;
	const selected = members.filter(touches);
	// Count saved records separately from tiles so a whole building still
	// counts once and a path under a chest counts as a separate record.
	const counts = {
		object: 0,
		building: 0,
		flooring: 0,
		soil: 0,
		tree: 0,
		terrain: 0,
		"large-terrain": 0,
		clump: 0,
		furniture: 0,
	};
	for (const member of selected) counts[member.kind] += 1;
	// Match the saved record identity so unsupported cosmetic plants stay
	// visible even though they use the same map art category as grass.
	const travellingTerrain = new Set(
		selected.flatMap(({ kind, index }) => {
			if (kind === "clump") return [`clump:${index}`];
			if (kind === "large-terrain") return [`bush:${index}`];
			if (
				kind === "flooring" ||
				kind === "soil" ||
				kind === "tree" ||
				kind === "terrain"
			)
				return [`terrain:${index}`];
			return [];
		}),
	);
	// Retain the marker for localization. A label alone loses details
	// such as a cosmetic plant sharing the grass sprite.
	const staying = new Map<string, { marker: TerrainMarker; count: number }>();
	for (const marker of terrain) {
		if (travellingTerrain.has(marker.id) || !touches(marker)) continue;
		const key = marker.label;
		staying.set(key, { marker, count: (staying.get(key)?.count ?? 0) + 1 });
	}

	const selectedIds = new Set(
		selected.map(({ kind, index }) => `${kind}:${index}`),
	);
	function operationSummary(operation: FarmGroupOperation) {
		// An unsupported member blocks the entire operation. List each distinct
		// reason once so a large selection does not repeat the same explanation.
		const problems = new Set<LocationProblem>();
		const distinct = problemIndex();
		if (occupancyIncomplete) problems.add(distinct(issue("recordFootprints")));
		for (const member of selected) {
			const problem = farmGroupMemberProblem(member, operation, selectedIds);
			if (problem !== undefined) problems.add(distinct(problem));
		}
		// Distinguish an empty selection from a selected group that policy blocks.
		const status =
			problems.size > 0
				? "blocked"
				: selected.length > 0
					? "needs-destination"
					: "empty";
		return {
			operation,
			status,
			count: status === "needs-destination" ? selected.length : 0,
			problems,
		} as const;
	}

	return {
		members: selected,
		counts,
		staying,
		move: operationSummary("move"),
		copy: operationSummary("copy"),
	};
}

/** Translate every saved footprint, including door approaches, by the same offset. */
export function farmMoveCells(
	members: readonly FarmMoveMember[],
	anchor: MapTile,
	destination: MapTile,
	bounds: Pick<LocationMap, "width" | "height"> = { width: 110, height: 110 },
) {
	return members.flatMap((member) => {
		const point = {
			x: member.x + destination.x - anchor.x,
			y: member.y + destination.y - anchor.y,
		};
		// Reject oversized rectangles before expanding them for either the
		// validator or the overlay. One marker represents the rejected member.
		if (
			![point.x, point.y, member.width, member.height].every(
				Number.isInteger,
			) ||
			point.x < 0 ||
			point.y < 0 ||
			member.width < 1 ||
			member.height < 1 ||
			point.x + member.width > bounds.width ||
			point.y + member.height > bounds.height
		)
			return [{ ...point, door: false, member, outside: true }];
		// Saved display names on furniture and objects do not establish building geometry.
		const cells =
			member.kind === "building"
				? buildingDestinationTiles(member, point)
				: farmRectangleTiles(point, member).map((tile) => ({
						...tile,
						door: false,
					}));
		return cells.map((cell) => ({ ...cell, member, outside: false }));
	});
}

/** Report the first member that prevents the whole selection from being edited. */
export function farmGroupSourceProblem(
	members: readonly FarmMoveMember[],
	operation: FarmGroupOperation,
) {
	const ids = new Set(members.map(({ kind, index }) => `${kind}:${index}`));
	for (const member of members) {
		const problem = farmGroupMemberProblem(member, operation, ids);
		if (problem !== undefined) return problem;
	}
	return undefined;
}

function farmGroupMemberProblem(
	member: FarmMoveMember,
	operation: FarmGroupOperation,
	ids: ReadonlySet<string>,
): LocationProblem | undefined {
	if (member.moveReason !== undefined)
		return namedProblem(memberSubject(member), member.moveReason);
	if (operation === "copy" && member.copyable !== true)
		return {
			kind: "unsupportedCopy",
			subject: memberSubject(member),
			message: `${member.name} is not supported by Copy.`,
		};
	const companion = member.companion;
	if (companion && !ids.has(`${companion.kind}:${companion.index}`))
		return {
			kind: companion.kind === "tree" ? "needsTree" : "needsTapper",
			subject: memberSubject(member),
			message: `${member.name} must travel with its ${companion.kind === "tree" ? "tree" : "tapper"}.`,
		};
	return undefined;
}

/** Check every destination cell while retaining the first reason for atomic Apply. */
export function previewFarmGroupMove(
	members: readonly FarmMoveMember[],
	anchor: MapTile,
	destination: MapTile,
	occupancy: FarmOccupancy,
	map?: Pick<
		LocationMap,
		"width" | "height" | "placement" | "buildable" | "diggable" | "noSprinklers"
	> &
		Partial<Pick<LocationMap, "noGrass" | "noTrees">>,
	operation: FarmGroupOperation = "move",
) {
	const blockedTiles = new Set<string>();
	if (
		![anchor.x, anchor.y, destination.x, destination.y].every(Number.isInteger)
	)
		return { problem: issue("invalidDestination"), blockedTiles };
	if (anchor.x === destination.x && anchor.y === destination.y)
		return { problem: issue("sameDestination"), blockedTiles };
	const sourceProblem = farmGroupSourceProblem(members, operation);
	if (sourceProblem !== undefined)
		return { problem: sourceProblem, blockedTiles };

	// A move vacates its own footprints. Copy leaves every source in place.
	const ids = new Set(
		operation === "move"
			? members.map(({ kind, index }) => `${kind}:${index}`)
			: [],
	);

	const remaining = {
		...occupancy,
		blocked: occupancy.blocked.filter(
			({
				objectIndex,
				buildingIndex,
				terrainIndex,
				furnitureIndex,
				clumpIndex,
				largeTerrainIndex,
			}) =>
				!ids.has(`object:${objectIndex}`) &&
				!ids.has(`building:${buildingIndex}`) &&
				!ids.has(`flooring:${terrainIndex}`) &&
				!ids.has(`soil:${terrainIndex}`) &&
				!ids.has(`tree:${terrainIndex}`) &&
				!ids.has(`terrain:${terrainIndex}`) &&
				!ids.has(`clump:${clumpIndex}`) &&
				!ids.has(`large-terrain:${largeTerrainIndex}`) &&
				!ids.has(`furniture:${furnitureIndex}`),
		),
	};
	// Apply the same saved-layer rule as Place after discounting vacated tiles.
	const bounds = map ?? { width: 110, height: 110 };
	const occupancyAt = indexFarmOccupancy(remaining, bounds);
	const matureTrunks = members.some(
		({ matureWildTree }) => matureWildTree === true,
	)
		? matureTreeTiles(remaining)
		: undefined;
	const claimed = new Map<
		string,
		{
			solid: FarmMoveMember | null;
			door: boolean;
			floor: boolean;
			blocksFloor: boolean;
			paired: boolean;
		}
	>();
	// Destination decorations use tile coordinates rather than member IDs.
	// If two records land on a blocked tile, both get the same red overlay.
	let firstProblem: LocationProblem | undefined;
	function markBlocked(key: string, reason: LocationProblem) {
		blockedTiles.add(key);
		firstProblem ??= reason;
	}

	// Check each translated cell against the map and the occupants that stay
	// in place. Track what the arriving group claims separately so we can
	// also catch conflicts between records in the same selection.
	const cells = farmMoveCells(members, anchor, destination, map);
	for (const cell of cells) {
		const { x, y, door, member } = cell;
		const key = `${x},${y}`;
		const subject = memberSubject(member, door);
		const label = door ? `${member.name} door approach` : member.name;
		if (
			cell.outside ||
			!Number.isInteger(x) ||
			!Number.isInteger(y) ||
			x < 0 ||
			y < 0 ||
			x >= (map?.width ?? 110) ||
			y >= (map?.height ?? 110)
		) {
			markBlocked(key, {
				kind: "bounds",
				subject,
				message: `${label} must fit on the farm.`,
			});
			continue;
		}
		const buildingTile = member.kind === "building" && !door;
		const soil = member.kind === "soil";
		const terrainBlocksFloor =
			soil ||
			member.kind === "tree" ||
			member.kind === "terrain" ||
			member.kind === "large-terrain" ||
			member.kind === "clump";
		// Cultivated soil needs the same ground the Till tool can use.
		const placementMask = soil
			? map?.diggable
			: buildingTile
				? map?.buildable
				: map?.placement;
		// Grass and trees retain their planting restrictions when relocated.
		// These masks are separate from the map's ordinary placement mask.
		const vegetationMask =
			member.grass === true
				? map?.noGrass
				: member.kind === "tree"
					? map?.noTrees
					: undefined;
		if (
			map &&
			(!farmMapAllowsPlacement(map, cell, placementMask) ||
				vegetationMask?.has(y * map.width + x) === true)
		)
			markBlocked(key, {
				kind: "map",
				subject,
				x,
				y,
				message: `${label} at (${x}, ${y}) is blocked by the farm map.`,
			});
		if (
			map &&
			member.sprinkler === true &&
			!farmMapAllowsSprinkler(map, { x, y })
		)
			markBlocked(key, {
				kind: "sprinkler",
				x,
				y,
				message: `Sprinklers are blocked at (${x}, ${y}).`,
			});
		const floor = member.kind === "flooring";
		const savedAtTile = occupancyAt(cell);
		const problem = farmOccupancyProblem(
			floor ? flooringOccupancy(savedAtTile) : savedAtTile,
			cell,
			!floor &&
				!terrainBlocksFloor &&
				(!buildingTile || member.allowsFlooring === true),
		);
		if (problem !== undefined) markBlocked(key, namedProblem(subject, problem));
		// Translation preserves the spacing within a group. Check for new
		// neighbors that stay in place, including the sources left by Copy.
		if (matureTrunks && member.matureWildTree === true) {
			const spacing = matureWildTreeSpacingProblem(matureTrunks, cell);
			if (spacing !== undefined)
				markBlocked(key, {
					kind: "matureSpacing",
					subject,
					message: `${label}: ${spacing.message}.`,
				});
		}

		// Open door approaches may share paths or another approach. Buildings
		// and flooring still use the same collision rule as separate moves.
		const prior = claimed.get(key) ?? {
			solid: null,
			door: false,
			floor: false,
			blocksFloor: false,
			paired: false,
		};
		const blocksFloor =
			terrainBlocksFloor || (buildingTile && member.allowsFlooring !== true);
		const solid = floor || door ? null : member;
		// Only the verified tapper pair may share a tree's tile. An object
		// already on bare soil or grass can keep its layer. Giant crops
		// form on top of bare soil, so both saved records travel together.
		const previousSolid = prior.solid;
		const sharesExistingGround =
			previousSolid !== null &&
			((member.kind === "object" &&
				(previousSolid.bareSoil === true || previousSolid.grass === true)) ||
				((member.bareSoil === true || member.grass === true) &&
					previousSolid.kind === "object") ||
				(member.giantCrop === true && previousSolid.bareSoil === true) ||
				(member.bareSoil === true && previousSolid.giantCrop === true));
		const sharesTapper =
			previousSolid !== null &&
			member.companion?.kind === previousSolid.kind &&
			member.companion?.index === previousSolid.index &&
			previousSolid.companion?.kind === member.kind &&
			previousSolid.companion?.index === member.index;
		const sharesTile = !prior.paired && (sharesExistingGround || sharesTapper);
		if (
			floor
				? prior.floor || prior.blocksFloor
				: (prior.solid !== null && !sharesTile) ||
					(!door && prior.door) ||
					(blocksFloor && prior.floor)
		)
			markBlocked(key, {
				kind: "overlap",
				subject,
				x,
				y,
				message: `${label} overlaps the moving group at (${x}, ${y}).`,
			});
		claimed.set(key, {
			solid: solid ?? prior.solid,
			paired: prior.paired || sharesTile,
			floor: prior.floor || floor,
			door: prior.door || door,
			blocksFloor: prior.blocksFloor || blocksFloor,
		});
	}
	// All arriving fruit trees need separation from nearby tree trunks.
	// Saplings also need the immediate ring clear apart from bare soil.
	if (members.some(({ fruitTree }) => fruitTree !== undefined)) {
		const growthAt = indexFarmOccupancy(
			fruitGrowthOccupancy(remaining),
			bounds,
		);
		const existingTrees = fruitTreeNeighbors(remaining);
		// A tapper can share a tree's claim, so index trunks directly from
		// the arriving records instead of the representative solid occupant.
		const arrivingTrees = new Set(
			cells.flatMap(({ x, y, member }) =>
				member.kind === "tree" ? [`${x},${y}`] : [],
			),
		);
		for (const { x, y, member } of cells) {
			if (member.fruitTree === undefined || blockedTiles.has(`${x},${y}`))
				continue;
			// Arrival claims include other records translated with the tree.
			const problem = fruitTreeSpacingProblem(
				{ x, y },
				(key) => existingTrees.has(key) || arrivingTrees.has(key),
				member.fruitTree === "young"
					? (tile, key) => {
							const neighbor = claimed.get(key);
							return (
								(neighbor?.solid != null && neighbor.solid.bareSoil !== true) ||
								neighbor?.paired === true ||
								neighbor?.floor === true ||
								farmOccupancyProblem(growthAt(tile), tile) !== undefined
							);
						}
					: undefined,
			);
			if (problem !== undefined)
				markBlocked(
					`${x},${y}`,
					member.fruitTree === "young"
						? growthProblem(x, y)
						: {
								kind: "treeNeighbor",
								x,
								y,
								message: `Fruit tree at (${x}, ${y}) is too close to another tree.`,
							},
				);
		}
	}
	// A stationary sapling may already have obstructions. Only charge the
	// edit for arriving records, after removing the footprints Move vacates.
	const saplingProblem = fruitSaplingClearance(remaining);
	for (const { x, y, door, member } of cells) {
		const key = `${x},${y}`;
		if (door || member.bareSoil === true || blockedTiles.has(key)) continue;
		const problem = saplingProblem({ x, y }, member.kind === "tree" ? 2 : 1);
		if (problem !== undefined) markBlocked(key, problem);
	}
	return { problem: firstProblem, blockedTiles };
}

/** Apply uses the same validator as the overlay and rejects any blocked cell. */
export function farmGroupMoveProblem(
	...request: Parameters<typeof previewFarmGroupMove>
) {
	return previewFarmGroupMove(...request).problem;
}

export function applyFarmGroupEdit(
	document: SaveDocument,
	action: EditFarmGroup,
	inventory?: InventoryIdentityState,
	map?: FarmMapRules,
) {
	const farm = document.SaveGame.locations?.[action.locationIndex];
	if (
		farm?.$type !== "StardewValley.Farm" ||
		farm.name !== "Farm" ||
		action.sources.length === 0 ||
		!map
	)
		return Result.fail(locationError(issue("noRecords")));
	// Resolve the requested records against the current save before checking
	// the destination. Matching coordinates catch stale anchors, and consuming
	// each lookup entry prevents the same source from being applied twice.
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
			return Result.fail(locationError(issue("recordGone")));
		available.delete(key);
		members.push(member);
	}
	const copying = action.type === "farm-group-copy";
	const problem = farmGroupMoveProblem(
		members,
		action.anchor,
		action.destination,
		readFarmOccupancy(farm),
		map,
		copying ? "copy" : "move",
	);
	if (problem !== undefined) return Result.fail(locationError(problem));

	// Validate before writing. Moves keep indexes and Copy appends independent
	// records, preserving the source indexes and storage identities.
	// Every record gets the same offset. Registered policies own the writes
	// for buildings, flooring, and objects; the remaining branches write
	// terrain and furniture back to their respective save collections.
	const { anchor } = action;
	for (const member of members) {
		const target = {
			x: member.x + action.destination.x - anchor.x,
			y: member.y + action.destination.y - anchor.y,
		};
		if (member.kind === "building") {
			const building = farm.buildings?.[member.index];
			if (building)
				buildingTransferPolicy(building).apply(
					building,
					target,
					action.type,
					farm,
				);
		} else if (member.kind === "flooring") {
			const entry = farm.terrainFeatures?.[member.index];
			if (entry)
				terrainTransferPolicy(entry)?.apply(entry, target, action.type, farm);
		} else if (member.kind === "object") {
			const entry = farm.objects?.[member.index];
			if (entry)
				objectTransferPolicy(entry).apply(entry, target, action.type, farm);
		} else if (member.kind === "clump") {
			const source = farm.resourceClumps?.[member.index];
			if (source && source.$type !== "$unknown") {
				const value = copying ? structuredClone(source) : source;
				value.tile = { ...value.tile, X: target.x, Y: target.y };
				if (copying) farm.resourceClumps?.push(value);
			}
		} else if (member.kind === "large-terrain") {
			const source = farm.largeTerrainFeatures?.[member.index];
			if (source && source.$type !== "$unknown") {
				const value = copying ? structuredClone(source) : source;
				value.tilePosition = {
					...value.tilePosition,
					X: target.x,
					Y: target.y,
				};
				if (copying) farm.largeTerrainFeatures?.push(value);
			}
		} else if (
			member.kind === "soil" ||
			member.kind === "tree" ||
			member.kind === "terrain"
		) {
			const entry = farm.terrainFeatures?.[member.index];
			if (entry) {
				const value = copying ? structuredClone(entry) : entry;
				value.key = { ...value.key, X: target.x, Y: target.y };
				// The dictionary owns the position. Keep any saved soil
				// coordinate mirror aligned without adding an optional field.
				if (
					value.value.$type === "StardewValley.TerrainFeatures.HoeDirt" &&
					value.value.Tile != null
				)
					value.value.Tile = { ...value.value.Tile, X: target.x, Y: target.y };
				if (
					value.value.$type === "StardewValley.TerrainFeatures.Bush" &&
					value.value.tilePosition != null
				)
					value.value.tilePosition = {
						...value.value.tilePosition,
						X: target.x,
						Y: target.y,
					};
				if (
					(value.value.$type ===
						"StardewValley.TerrainFeatures.ResourceClump" ||
						value.value.$type === "StardewValley.TerrainFeatures.GiantCrop") &&
					value.value.tile != null
				)
					value.value.tile = { ...value.value.tile, X: target.x, Y: target.y };
				if (copying) farm.terrainFeatures?.push(value);
			}
		} else {
			const source = farm.furniture?.[member.index];
			const item = copying ? structuredClone(source) : source;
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
				// Both rectangles use absolute pixels. Stardew restores the default
				// rectangle when rotation wraps back to its starting orientation.
				item.boundingBox = translateFurnitureBox(box, dx, dy);
				if (item.defaultBoundingBox != null)
					item.defaultBoundingBox = translateFurnitureBox(
						item.defaultBoundingBox,
						dx,
						dy,
					);
				item.tileLocation = {
					...item.tileLocation,
					X: (item.tileLocation?.X ?? member.x) + dx,
					Y: (item.tileLocation?.Y ?? member.y) + dy,
				};
				if (copying) farm.furniture?.push(item);
			}
		}
	}
	// Storage paths stay stable when copies append. Allocate fresh slot
	// handles for each new local inventory as part of the same history entry.
	if (copying && inventory) {
		const identities = { ...inventory.identities };
		let nextIdentity = inventory.nextIdentity;
		const allocateIdentity = () => `item:${++nextIdentity}`;
		for (const owner of inventoryContainers(document)) {
			if (owner.kind === "chest" && !Object.hasOwn(identities, owner.id))
				identities[owner.id] = owner.slots.map(allocateIdentity);
		}
		inventory = { ...inventory, identities, nextIdentity };
	}
	return Result.succeed({
		label: `${copying ? "Copy" : "Move"} ${members.length} farm ${members.length === 1 ? "record" : "records"}`,
		description: mapEdit(copying ? "copy" : "move", members.length),
		review: "standalone" as const,
		inventory,
	});
}
