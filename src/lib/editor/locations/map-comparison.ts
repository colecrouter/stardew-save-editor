import {
	itemDescriptionKey,
	savedItemLabel,
} from "../inventory/item-description-key.ts";
import type { ItemMetadata } from "../inventory/item-metadata.ts";
import { resolveItemMetadata } from "../inventory/resolve-item-metadata.ts";
import type { FieldReviewChange } from "../review/review-contract.ts";
import type { SaveDocument } from "../session/domain.ts";
import { describeFarmBuilding } from "./building-move.ts";
import { flooringMaterialName } from "./flooring.ts";
import type { MapTile } from "./interaction.ts";
import { farmFurnitureBounds } from "./placement.ts";
import { readFarmTerrain, type TerrainMarker } from "./terrain.ts";

type Layer = "terrain" | "object" | "building" | "furniture" | "clump" | "bush";
export type TerrainCaption = Pick<
	TerrainMarker,
	"kind" | "material" | "clumpSprite" | "cosmetic" | "planted" | "tapped"
>;
type Occupant =
	| {
			kind: "terrain";
			marker: TerrainCaption;
			moisture?: number | undefined;
			name: string;
	  }
	| { kind: "building"; name: string; nameMissing: boolean }
	| {
			kind: "item";
			name: string;
			displayNameFormat?: string | undefined;
			descriptionKey?: string | undefined;
	  };
export interface MapComparison {
	layer: Layer;
	tiles: readonly MapTile[];
	before: Occupant | null;
	after: Occupant | null;
}
interface Cell extends MapTile {
	layer: Layer;
	value: Occupant;
}

// Compare anchors within each saved collection. A chest and the floor below
// it can change independently. Array offsets shift even on a simple removal.
function cells(document: SaveDocument, catalog?: ItemMetadata) {
	const result = new Map<string, Cell | null>();
	function add(layer: Layer, { x, y }: MapTile, value: Occupant) {
		const key = `${layer}/${x}/${y}`;
		// An ambiguous anchor on either side stays in the technical report.
		result.set(key, result.has(key) ? null : { layer, x, y, value });
	}
	for (const farm of document.SaveGame.locations ?? []) {
		if (farm?.$type !== "StardewValley.Farm" || farm.name !== "Farm") continue;
		for (const marker of readFarmTerrain(farm)) {
			const { kind, material, clumpSprite, cosmetic, planted, tapped, soil } =
				marker;
			// Keep the caption facts only. Sprite frames and collection indices are
			// transient and would turn changes in drawing order into false edits.
			const layer = marker.id.startsWith("clump:")
				? "clump"
				: marker.id.startsWith("bush:")
					? "bush"
					: "terrain";
			add(layer, marker, {
				kind: "terrain",
				marker: {
					kind,
					...(material !== undefined && { material }),
					...(clumpSprite !== undefined && { clumpSprite }),
					...(cosmetic !== undefined && { cosmetic }),
					...(planted !== undefined && { planted }),
					...(tapped !== undefined && { tapped }),
				},
				moisture: soil?.moisture,
				name:
					material !== undefined
						? (flooringMaterialName(material) ?? material)
						: marker.label,
			});
		}
		for (const [index, building] of (farm.buildings ?? []).entries()) {
			const marker = describeFarmBuilding(building, index);
			if (marker)
				add("building", marker, {
					kind: "building",
					name: marker.name,
					nameMissing: marker.nameMissing,
				});
		}
		// Carry the same label override and ingredient identity as the inspector
		// so moving or removing an object preserves its displayed name in Review.
		for (const { key, value } of farm.objects ?? []) {
			if (
				key.X === undefined ||
				key.Y === undefined ||
				value.$type === "$unknown"
			)
				continue;
			const info = resolveItemMetadata(value, catalog);
			add(
				"object",
				{ x: key.X, y: key.Y },
				{
					kind: "item",
					name: value.name ?? value.itemId ?? "—",
					...savedItemLabel(value, info),
					descriptionKey: info ? itemDescriptionKey(info) : undefined,
				},
			);
		}
		for (const item of farm.furniture ?? []) {
			if (!item || item.$type === "$unknown") continue;
			const bounds = farmFurnitureBounds(item);
			if (!bounds) continue;
			const info = resolveItemMetadata(item, catalog);
			add("furniture", bounds, {
				kind: "item",
				name: item.name ?? item.itemId ?? "—",
				descriptionKey: info ? itemDescriptionKey(info) : undefined,
			});
		}
	}
	return result;
}

// Group equal transitions after matching tiles, so a move cannot disappear
// just because the total number of objects on the farm stayed the same.
export function compareMap(
	original: SaveDocument,
	current: SaveDocument,
	catalog?: ItemMetadata,
): FieldReviewChange[] {
	const old = cells(original, catalog),
		next = cells(current, catalog);
	const groups = new Map<string, MapComparison & { tiles: MapTile[] }>();
	for (const key of new Set([...old.keys(), ...next.keys()])) {
		const a = old.get(key),
			b = next.get(key);
		if (a === null || b === null) continue;
		const cell = a ?? b;
		if (!cell) continue;
		const { layer, x, y } = cell;
		const before = a?.value ?? null,
			after = b?.value ?? null;
		if (JSON.stringify(before) === JSON.stringify(after)) continue;
		const transition = JSON.stringify([layer, before, after]);
		const group = groups.get(transition) ?? { layer, tiles: [], before, after };
		group.tiles.push({ x, y });
		groups.set(transition, group);
	}
	// Never claim an entire patch for a map record. It may also carry
	// inventory contents, crop state or mod data absent from the summary.
	return Array.from(groups.values(), (map) => ({
		_tag: "FieldChanged",
		map,
		subject: map.tiles.map(({ x, y }) => `(${x}, ${y})`).join(", "),
		label: map.layer,
		before: map.before?.name ?? null,
		after: map.after?.name ?? null,
	}));
}
