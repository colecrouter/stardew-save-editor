import type { ItemInformation } from "$types/items";

import { readCatalogColor, readRgba } from "../../shared/color.ts";
import { Sprite } from "../../ui/art/Sprite.svelte.ts";
import type { ImmutableView } from "../session/immutable-view.ts";
import { canEquipItem, equipmentSlots } from "./equipment.ts";
import { type InventoryValue, isSavedItem } from "./inventory-values.ts";
import { itemDescriptionKey } from "./item-description-key.ts";
import {
	ItemNameHelper,
	readCatalogItem,
	resolveCatalogItem,
} from "./item-identity.ts";
import type { ItemMetadata } from "./item-metadata.svelte.ts";
import { getItemPropertyFields } from "./item-properties.ts";
import type { TrinketRollContext } from "./TrinketStats.ts";

/** Plain drawing instructions: renderers need no saved record, catalog or Sprite instance. */
export interface ItemVisual {
	readonly sheet: string;
	readonly sheetSize: { readonly width: number; readonly height: number };
	readonly sourceRect: {
		readonly x: number;
		readonly y: number;
		readonly width: number;
		readonly height: number;
	};
	readonly layers: readonly {
		readonly rect: ItemVisual["sourceRect"];
		readonly tint?: readonly number[] | undefined;
	}[];
	readonly quality?: number | undefined;
}

/** Catalog matches are display hints, including for opaque mod subclasses.
 * An omitted catalog leaves the match unresolved. Editing and equipment policy
 * still check the saved class independently.
 */
export function resolveItemMetadata(
	raw: InventoryValue,
	catalog?: ItemMetadata,
): ItemInformation | undefined {
	if (!isSavedItem(raw)) return undefined;
	const identity = raw.$type === "$unknown" ? readCatalogItem(raw) : raw;
	return identity && catalog
		? resolveCatalogItem(identity, catalog)
		: undefined;
}

/** Resolve sprite layers for a saved item. Callers can supply an existing
 * metadata match. Sprites that depend on a second item, such as smoked fish,
 * also need the catalog for the ingredient lookup.
 */
export function readItemVisual(
	raw: InventoryValue,
	catalog?: ItemMetadata,
	info = resolveItemMetadata(raw, catalog),
): ItemVisual | undefined {
	return projectItemVisual(raw, info, catalog);
}

// Presentation already resolved metadata. Keep that result, including absence,
// rather than repeating failed catalog lookup when assembling its visual.
function projectItemVisual(
	raw: InventoryValue,
	info: ItemInformation | undefined,
	catalog?: ItemMetadata,
): ItemVisual | undefined {
	if (!isSavedItem(raw) || !info) return undefined;
	const smoked = info._key === "SmokedFish";
	const ingredient =
		raw.$type === "$unknown"
			? readCatalogItem(raw)?.preservedParentSheetIndex
			: raw.$type === "StardewValley.Object" ||
				  raw.$type === "StardewValley.Objects.ColoredObject"
				? raw.preservedParentSheetIndex
				: undefined;
	const tint =
		raw.$type === "StardewValley.Objects.Clothing"
			? readRgba(raw.clothesColor)
			: raw.$type === "StardewValley.Objects.ColoredObject"
				? readRgba(raw.color)
				: undefined;
	return spriteVisual(
		info,
		smoked && (typeof ingredient === "string" || typeof ingredient === "number")
			? catalog?.objects.get(String(ingredient).replace(/^\([^)]*\)/, ""))
			: undefined,
		{
			// A saved shirt still draws its mask when a dye value is absent.
			clothing: raw.$type === "StardewValley.Objects.Clothing",
			colored: raw.$type === "StardewValley.Objects.ColoredObject",
			tint,
			tintBase:
				raw.$type === "StardewValley.Objects.ColoredObject" &&
				raw.colorSameIndexAsParentSheetIndex === true,
			quality: raw.quality,
		},
	);
}

/** Render a generated item directly, with the defaults a newly created item uses. */
export function readCatalogChoiceVisual(
	info: ItemInformation,
	catalog: ItemMetadata,
): ItemVisual | undefined {
	const ingredient =
		"unpreservedItemId" in info ? info.unpreservedItemId : undefined;
	const clothing = info._type === "Shirt" || info._type === "Pants";
	const colored =
		info._type === "Object" && info.color != null && info.color !== "";
	return spriteVisual(
		info,
		ingredient === undefined ? undefined : catalog.objects.get(ingredient),
		{
			clothing,
			colored,
			tint: clothing
				? info.canBeDyed === true
					? [255, 255, 255, 255]
					: undefined
				: colored && info.color !== undefined
					? readCatalogColor(info.color)
					: undefined,
		},
	);
}

function spriteVisual(
	info: ItemInformation,
	ingredient: ItemInformation | undefined,
	options: {
		clothing: boolean;
		colored: boolean;
		tint: readonly number[] | undefined;
		tintBase?: boolean;
		quality?: unknown;
	},
): ItemVisual | undefined {
	const smoked = info._key === "SmokedFish";
	// Smoked fish use the ingredient icon, retaining an unknown fallback when absent.
	if (smoked && !ingredient) return undefined;
	const sprite = new Sprite(smoked && ingredient ? ingredient : info);
	if (sprite.sourceRect.width <= 0 || sprite.sourceRect.height <= 0)
		return undefined;
	const layers: ItemVisual["layers"][number][] = [
		{ rect: { ...sprite.sourceRect } },
	];
	if (smoked) {
		layers.push({ rect: { ...sprite.sourceRect }, tint: [80, 30, 10, 153] });
	} else if (
		options.clothing &&
		(info._type === "Shirt" || info._type === "Pants")
	) {
		// Shirts overlay their second-sheet dye mask; pants tint their full base.
		if (info._type === "Shirt")
			layers.push({
				rect: {
					...sprite.sourceRect,
					x: sprite.sourceRect.x + sprite.sheetSize.width / 2,
				},
				tint: options.tint,
			});
		else
			layers.splice(0, 1, {
				rect: { ...sprite.sourceRect },
				tint: options.tint,
			});
	} else if (options.colored) {
		// Some saved colors multiply the base; others use an adjacent overlay cell.
		if (options.tintBase === true)
			layers.splice(0, 1, {
				rect: { ...sprite.sourceRect },
				tint: options.tint,
			});
		else
			layers.push({ rect: { ...sprite.getSourceRect(1) }, tint: options.tint });
	}
	return {
		sheet: sprite.sheet,
		sheetSize: { ...sprite.sheetSize },
		sourceRect: { ...sprite.sourceRect },
		layers,
		// Normal and unknown grades have no visible quality badge.
		quality:
			options.quality === 1 || options.quality === 2 || options.quality === 4
				? options.quality
				: undefined,
	};
}

/** Project a saved item's label, properties, equipment eligibility, and art.
 * Without a catalog match, use saved-field fallbacks and leave catalog art
 * and the description key unavailable.
 */
export function readItemPresentation(
	raw: InventoryValue,
	catalog?: ItemMetadata,
	context?: TrinketRollContext,
	metadata = resolveItemMetadata(raw, catalog),
) {
	return projectItemPresentation(raw, context, metadata, catalog);
}

function projectItemPresentation(
	raw: InventoryValue,
	context: TrinketRollContext | undefined,
	metadata: ItemInformation | undefined,
	catalog?: ItemMetadata,
) {
	const saved = isSavedItem(raw) ? raw : undefined;
	// Opaque subclasses may supply a readable name, but only the catalog's checked
	// scalar projection may interpret their otherwise untyped extension fields.
	const catalogItem =
		saved?.$type === "$unknown" ? readCatalogItem(saved) : saved;
	const readableName = catalogItem ? ItemNameHelper(catalogItem) : undefined;
	return {
		name: readableName ?? "Unknown item",
		// Use the resolved catalog identity, including flavored variants. The
		// inspector can request text independently of visual and edit data.
		descriptionKey: metadata ? itemDescriptionKey(metadata) : undefined,
		visual: projectItemVisual(raw, metadata, catalog),
		properties: getItemPropertyFields(raw, metadata, context),
		allowedEquipmentSlots: equipmentSlots.filter((key) =>
			canEquipItem(raw, key),
		),
	};
}

/** UI-facing item meaning; saved records and catalog metadata remain adapter-owned. */
export type ItemPresentation = ImmutableView<
	ReturnType<typeof readItemPresentation>
>;
