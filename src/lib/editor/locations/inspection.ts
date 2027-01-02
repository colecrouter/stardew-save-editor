import {
	itemDescriptionKey,
	savedItemLabel,
} from "../inventory/item-description-key.ts";
import type { ItemMetadata } from "../inventory/item-metadata.ts";
import {
	type ItemVisual,
	readItemVisual,
} from "../inventory/item-presentation.ts";
import { resolveItemMetadata } from "../inventory/resolve-item-metadata.ts";
import type { Location, SaveDocument } from "../session/domain.ts";
import { isKnownLocation, savedType } from "../session/saved-types.ts";
import {
	chestOwnerId,
	objectStorage,
	placedObjectPath,
} from "../storage/chest-storage.ts";
import {
	describeGroupMoveBuilding,
	type FarmBuildingMarker,
} from "./building-move.ts";
import { type FarmMoveMember, readFarmMoveMembers } from "./group-move.ts";
import { type FarmMap, farmMapForLayout } from "./map-rules.ts";
import {
	farmFurnitureBounds,
	type FarmOccupancy,
	readFarmOccupancy,
} from "./placement.ts";
import {
	countSharedChestEndpoints,
	readRemovalTargets,
	type RemovalTarget,
} from "./removal.ts";
import { farmPlantingSeason } from "./soil.ts";
import { readFarmTerrain, type TerrainMarker } from "./terrain.ts";
import { fenceFrame, type WorldFrame } from "./world-art.ts";

// A saved uniqueName may itself contain the path separator. Keep each
// component intact and distinguish generated placeholders from saved text.
type LocationPart =
	| { id: string }
	| { custom: string }
	| { missing: "location" | "interior" | "unnamed" };

export interface LocationInspection {
	parts: readonly LocationPart[];
	id: string;
	name: string;
	readable: boolean;
	farmMap?: FarmMap | undefined;
	farmLayout?: string | undefined;
	farmSeason?: ReturnType<typeof farmPlantingSeason>;
	terrain?: readonly TerrainMarker[] | undefined;
	sharedChestEndpoints?: Readonly<Partial<Record<string, number>>> | undefined;
	removalTargets?: readonly RemovalTarget[] | undefined;
	greenhouseRepaired?: boolean | undefined;
	furniture?:
		| readonly {
				index: number;
				name: string;
				descriptionKey?: string | undefined;
				nameFallback?: "furniture" | undefined;
				x: number;
				y: number;
				width: number;
				height: number;
				sprite?:
					| {
							sourceX: number;
							sourceY: number;
							width: number;
							height: number;
							x: number;
							y: number;
							flipped: boolean;
					  }
					| undefined;
		  }[]
		| undefined;
	buildings?: readonly FarmBuildingMarker[] | undefined;
	farmOccupancy?: FarmOccupancy | undefined;
	moveMembers?: readonly FarmMoveMember[] | undefined;
	objects: readonly {
		index: number;
		x?: number | undefined;
		y?: number | undefined;
		name: string;
		descriptionKey?: string | undefined;
		displayNameFormat?: string | undefined;
		nameFallback?: "unknown" | "unnamed" | undefined;
		type: string;
		chestOwnerId?: string | undefined;
		visual?: ItemVisual | undefined;
		worldFrame?: WorldFrame | undefined;
	}[];
}

/** Map hit testing and the unmapped-record fallback use the same tile bounds. */
export function objectMapTile(
	{ x, y }: LocationInspection["objects"][number],
	{ width, height }: { width: number; height: number },
) {
	return x !== undefined &&
		y !== undefined &&
		Number.isInteger(x) &&
		Number.isInteger(y) &&
		x >= 0 &&
		y >= 0 &&
		x < width &&
		y < height
		? { x, y }
		: undefined;
}

/** Inspect saved locations, map positions, and storage links.
 * Pass the item catalog to resolve object sprites and check furniture frames
 * against their sheets. Omitting it leaves those sprites out while preserving
 * saved positions, collision information, and storage links.
 */
export function readLocations(
	document: SaveDocument,
	catalog?: ItemMetadata,
): LocationInspection[] {
	const locations: LocationInspection[] = [];
	let sharedChestEndpoints:
		| Readonly<Partial<Record<string, number>>>
		| undefined;
	function visit(
		location: Location | null,
		id: string,
		path: string,
		parent?: string,
		ancestors: readonly LocationPart[] = [],
	) {
		// The path identifies one saved record even when interiors share map names.
		// Keep opaque locations in the list without attempting to decode their data.
		if (!isKnownLocation(location)) {
			locations.push({
				id,
				parts: [
					...ancestors,
					{ missing: parent === undefined ? "location" : "interior" },
				],
				name:
					parent === undefined
						? "Unknown location"
						: `${parent} / Unknown interior`,
				readable: false,
				objects: [],
			});
			return;
		}
		const name = location.uniqueName ?? location.name ?? "Unnamed location";
		const part: LocationPart =
			location.uniqueName != null
				? { custom: location.uniqueName }
				: location.name != null
					? { id: location.name }
					: { missing: "unnamed" };
		const parts = [...ancestors, part];
		const label = parent === undefined ? name : `${parent} / ${name}`;
		// Farm records share their saved name across layouts. Use the save's
		// layout ID to select the export whose grid matches the saved tiles.
		const isFarm =
			parent === undefined &&
			location.$type === "StardewValley.Farm" &&
			location.name === "Farm";
		// Stardew defaults older saves without whichFarm to the Standard layout.
		const farmLayout = isFarm
			? (document.SaveGame.whichFarm ?? "0").trim()
			: undefined;
		const farmMap = isFarm
			? farmMapForLayout(farmLayout, location.greenhouseMoved)
			: undefined;
		locations.push({
			id,
			name: label,
			parts,
			farmMap,
			farmLayout,
			farmSeason: isFarm
				? farmPlantingSeason(document.SaveGame.currentSeason)
				: undefined,
			terrain:
				isFarm && farmMap !== undefined ? readFarmTerrain(location) : undefined,
			moveMembers:
				isFarm && farmMap !== undefined
					? readFarmMoveMembers(location)
					: undefined,
			greenhouseRepaired: isFarm ? location.greenhouseUnlocked : undefined,
			// Use the same saved bounds as placement so furniture covers exactly
			// the tiles it reserves, including any change from rotation.
			furniture:
				isFarm && farmMap !== undefined
					? (location.furniture ?? []).flatMap((item, index) => {
							if (!item || item.$type === "$unknown") return [];
							const bounds = farmFurnitureBounds(item);
							const metadata = resolveItemMetadata(item, catalog);
							return bounds
								? [
										{
											...bounds,
											index,
											name: item.name ?? item.itemId ?? "Furniture",
											descriptionKey: metadata
												? itemDescriptionKey(metadata)
												: undefined,
											nameFallback:
												item.name == null && item.itemId == null
													? ("furniture" as const)
													: undefined,
											sprite: readFurnitureSprite(
												item,
												metadata && readItemVisual(item, catalog, metadata),
											),
										},
									]
								: [];
						})
					: undefined,
			buildings:
				isFarm && farmMap !== undefined
					? (location.buildings ?? []).flatMap(
							(building, index) =>
								describeGroupMoveBuilding(building, index) ?? [],
						)
					: undefined,
			// Build the world counts once for previews that can remove an endpoint.
			sharedChestEndpoints:
				isFarm && farmMap !== undefined
					? (sharedChestEndpoints ??= countSharedChestEndpoints(document))
					: undefined,
			removalTargets:
				isFarm && farmMap !== undefined
					? readRemovalTargets(location)
					: undefined,
			farmOccupancy:
				isFarm && farmMap !== undefined
					? readFarmOccupancy(location)
					: undefined,
			readable: location.objects !== undefined,
			// The dictionary key supplies the saved tile coordinate. Keep missing
			// values visible as unknown rather than guessing from the object payload.
			objects: (location.objects ?? []).map(({ key, value }, index) => {
				const storage = objectStorage(value);
				// Resolve the catalog identity once for both map art and labels.
				// Unmapped objects still need a name in the record chooser.
				const metadata = resolveItemMetadata(value, catalog);
				return {
					index,
					// Storage and the map use the same path for direct and nested containers.
					chestOwnerId: storage
						? chestOwnerId(placedObjectPath(path, index) + storage.suffix)
						: undefined,
					visual:
						farmMap === undefined || !metadata
							? undefined
							: readItemVisual(value, catalog, metadata),
					worldFrame:
						farmMap !== undefined && value.$type === "StardewValley.Fence"
							? fenceFrame(value.itemId, value.whichType, value.isGate === true)
							: undefined,
					x: key.X,
					y: key.Y,
					name:
						value.$type === "$unknown"
							? "Unknown object"
							: (value.name ?? value.itemId ?? "Unnamed object"),
					...savedItemLabel(value, metadata),
					descriptionKey: metadata ? itemDescriptionKey(metadata) : undefined,
					nameFallback:
						value.$type === "$unknown"
							? "unknown"
							: value.name == null && value.itemId == null
								? "unnamed"
								: undefined,
					type:
						value.$type === "$unknown"
							? "Unknown type"
							: (savedType(value) ?? "Object"),
				};
			}),
		});
		for (const [index, building] of (location.buildings ?? []).entries()) {
			if (building && building.$type !== "$unknown" && building.indoors)
				visit(
					building.indoors,
					`${id}/${index}`,
					`${path}.buildings.${index}.indoors`,
					label,
					parts,
				);
		}
	}
	for (const [index, location] of (document.SaveGame.locations ?? []).entries())
		visit(location, String(index), `locations.${index}`);
	return locations;
}

type Farm = Extract<
	NonNullable<NonNullable<SaveDocument["SaveGame"]["locations"]>[number]>,
	{ $type: "StardewValley.Farm" }
>;
type Furniture = Exclude<
	NonNullable<NonNullable<Farm["furniture"]>[number]>,
	{ $type: "$unknown" }
>;

/** Project the saved world frame only when it matches the shipped vanilla sheet. */
function readFurnitureSprite(item: Furniture, visual: ItemVisual | undefined) {
	const box = item.boundingBox;
	const { X, Y, Width, Height } = item.sourceRect ?? {};
	if (
		visual?.sheet !== "furniture.png" ||
		box?.X === undefined ||
		box.Y === undefined ||
		box.Height === undefined ||
		X === undefined ||
		Y === undefined ||
		Width === undefined ||
		Height === undefined ||
		X < 0 ||
		Y < 0 ||
		Width <= 0 ||
		Height <= 0 ||
		X + Width > visual.sheetSize.width ||
		Y + Height > visual.sheetSize.height
	)
		return undefined;

	// World tiles are 64 game pixels, four times the source art scale.
	// The game aligns the bottom of the frame with the saved collision box.
	return {
		sourceX: X,
		sourceY: Y,
		width: Width,
		height: Height,
		x: box.X / 64,
		y: (box.Y + box.Height) / 64 - Height / 16,
		flipped: item.flipped === true,
	};
}

/** Pick furniture from either its saved footprint or its visible drawing rectangle. */
export function furnitureAtTile(
	furniture: NonNullable<LocationInspection["furniture"]>,
	tile: { x: number; y: number },
) {
	return furniture.filter(
		({ x, y, width, height, sprite }) =>
			(tile.x >= x &&
				tile.x < x + width &&
				tile.y >= y &&
				tile.y < y + height) ||
			(sprite !== undefined &&
				tile.x + 1 > sprite.x &&
				tile.x < sprite.x + sprite.width / 16 &&
				tile.y + 1 > sprite.y &&
				tile.y < sprite.y + sprite.height / 16),
	);
}
