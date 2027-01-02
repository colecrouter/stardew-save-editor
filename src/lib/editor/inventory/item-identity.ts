import type { ItemInformation } from "$types/items";

import { isRecord } from "../../shared/unknown.ts";
import type { ItemMetadata } from "./item-metadata.ts";

// Catalog lookups need only semantic item identity, not an entire saved record.
// Catalog inputs are transient checked projections; unavailable identity fields
// can be explicitly undefined without changing the source save record.
export interface CatalogItem {
	name?: string | undefined;
	itemId?: string | number | null | undefined;
	preservedParentSheetIndex?: string | number | null | undefined;
	preserve?: string | null | undefined;
	upgradeLevel?: number | undefined;
	bigCraftable?: boolean | undefined;
	$type?: string | undefined;
}

/** Project opaque saved metadata into the small catalog input contract. Unknown
 * extension fields stay on the save; only checked identity/display fields cross
 * into catalog string operations. */
export function readCatalogItem(value: unknown): CatalogItem | undefined {
	if (!isRecord(value)) return undefined;
	const raw = value;
	const scalar = (
		input: unknown,
	): input is string | number | null | undefined =>
		input == null || typeof input === "string" || typeof input === "number";
	if (
		!scalar(raw["itemId"]) ||
		!scalar(raw["preservedParentSheetIndex"]) ||
		(raw["name"] != null && typeof raw["name"] !== "string")
	)
		return undefined;
	return {
		name: typeof raw["name"] === "string" ? raw["name"] : undefined,
		itemId: raw["itemId"],
		preservedParentSheetIndex: raw["preservedParentSheetIndex"],
		preserve: typeof raw["preserve"] === "string" ? raw["preserve"] : undefined,
		upgradeLevel:
			typeof raw["upgradeLevel"] === "number" ? raw["upgradeLevel"] : undefined,
		bigCraftable:
			typeof raw["bigCraftable"] === "boolean"
				? raw["bigCraftable"]
				: undefined,
		$type: typeof raw["$type"] === "string" ? raw["$type"] : undefined,
	};
}

function hasUpgradeLevel(
	item: CatalogItem,
): item is CatalogItem & { upgradeLevel: number } {
	return "upgradeLevel" in item && typeof item.upgradeLevel === "number";
}

export const ItemNameHelper = (item: CatalogItem) => {
	if (item.name === "Fishing Rod") {
		if (hasUpgradeLevel(item)) {
			switch (item.upgradeLevel) {
				case 0:
					return "Bamboo Pole";
				case 1:
					return "Training Rod";
				case 2:
					return "Fiberglass Rod";
				case 3:
					return "Iridium Rod";
			}
		}
	}

	// No scythe, milking pail, or shears
	const tools = ["Pickaxe", "Axe", "Hoe", "Watering Can"];
	for (const tool of tools) {
		if ((item.name ?? "").endsWith(tool)) {
			if (hasUpgradeLevel(item)) {
				switch (item.upgradeLevel) {
					case 4:
						return `Iridium ${tool}`;
					case 3:
						return `Gold ${tool}`;
					case 2:
						return `Steel ${tool}`;
					case 1:
						return `Copper ${tool}`;
					default:
						return tool;
				}
			}
		}
	}

	return item.name;
};

function normalizeItemKey(itemId: CatalogItem["itemId"]): string | undefined {
	if (itemId == null) return undefined;
	if (typeof itemId === "number") return itemId.toString();
	return itemId.replace(/^\([^)]*\)/, "");
}

function getExpectedMetadataTypes(
	item: CatalogItem,
): ItemInformation["_type"][] {
	// Big craftables are saved as Objects (or Chests, Casks...) with a flag, and
	// their IDs overlap with objects' (Chest 130 is also Tuna), so check it first
	if (item.bigCraftable === true) return ["BigCraftable"];

	// The document carries CLR type IDs. The last segment selects the catalog family.
	const type = item.$type?.split(/[.+]/).at(-1);
	switch (type) {
		case "Hat":
			return ["Hat"];
		case "Boots":
			return ["Boots"];
		case "Clothing":
			return ["Shirt", "Pants"];
		case "Ring":
		case "CombinedRing":
			return ["Object"];
		case "ColoredObject":
		case "Object":
		case "Cask":
			return ["Object"];
		case "Furniture":
			return ["Furniture"];
		case "Mannequin":
			return ["Mannequin"];
		case "Trinket":
			return ["Trinket"];
		case "MeleeWeapon":
			return ["Weapon"];
		case "Tool":
		case "FishingRod":
		case "WateringCan":
		case "Slingshot":
		case "Pickaxe":
		case "Axe":
		case "Pan":
		case "Hoe":
		case "MilkPail":
		case "Shears":
		case "Wand":
			return ["Tool"];
		case undefined:
		default:
			return [];
	}
}

function getDirectMetadataMatch(item: CatalogItem, catalog: ItemMetadata) {
	const lookupKey = normalizeItemKey(item.itemId);
	if (!(lookupKey != null && lookupKey !== "")) return undefined;

	// Products share an ID across flavors. Retain the base for art and
	// descriptions, but let an exact ingredient match win in either row order.
	const ingredient = normalizeItemKey(item.preservedParentSheetIndex);
	for (const expectedType of getExpectedMetadataTypes(item)) {
		let base: ItemInformation | undefined;
		for (const [, metadata] of catalog.entries) {
			if (metadata._key !== lookupKey || metadata._type !== expectedType)
				continue;
			const flavor =
				"unpreservedItemId" in metadata
					? metadata.unpreservedItemId
					: undefined;
			if (flavor == null || flavor === "") {
				if (ingredient === undefined) return metadata;
				base = metadata;
			} else if (flavor === ingredient) return metadata;
		}
		if (base) return base;
	}
	return undefined;
}

function getPreservedMetadata(item: CatalogItem, catalog: ItemMetadata) {
	const lookupKey = normalizeItemKey(item.itemId);
	if (
		!(lookupKey != null && lookupKey !== "") ||
		item.preserve === undefined ||
		item.preserve === null
	) {
		return undefined;
	}

	// Stardew's flavored preserve items keep a runtime-generated Name like
	// "Anchovy Roe" or "Poppy Honey", but their stable identity is still the
	// base object ID plus preserve flags. Resolve those items from the object ID
	// first so imported save data doesn't depend on matching every dynamic name
	// we might see in the wild.
	return getDirectMetadataMatch(
		{ ...item, $type: "StardewValley.Object" },
		catalog,
	);
}

// Callers with a resource snapshot use it for the full identity lookup.
export function resolveCatalogItem(item: CatalogItem, catalog: ItemMetadata) {
	if (item.name === "Shirt") {
		return catalog.shirts.get((item.itemId ?? "").toString());
	}

	const directMetadataMatch = getDirectMetadataMatch(item, catalog);
	if (directMetadataMatch) return directMetadataMatch;

	const helperName = ItemNameHelper(item);
	const directMatch =
		helperName != null && helperName !== ""
			? catalog.byName.get(helperName)
			: undefined;
	// A saved ID rules out name-only matches to a different catalog item.
	const savedKey = normalizeItemKey(item.itemId);
	if (
		directMatch &&
		(savedKey === undefined || savedKey === "" || directMatch._key === savedKey)
	)
		return directMatch;

	return getPreservedMetadata(item, catalog);
}
