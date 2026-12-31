import type { ItemInformation } from "$types/items";

import type { SavedItem } from "./inventory-values.ts";

/** Use the same tab-separated identity as the extractor. The name distinguishes
 * flavored variants with one type and game ID, while IDs disambiguate names. */
export function itemDescriptionKey(
	item: Pick<ItemInformation, "_type" | "_key" | "name">,
) {
	return `${item._type}\t${item._key}\t${item.name}`;
}

// Keep the display override independent of the description key. A product
// with an uncatalogued ingredient can still use its base description and art.
export function savedItemLabel(
	item: SavedItem | undefined,
	info: ItemInformation | undefined,
): { displayNameFormat?: string } {
	if (!item || item.$type === "$unknown") return {};
	if ("displayNameFormat" in item && typeof item.displayNameFormat === "string")
		return { displayNameFormat: item.displayNameFormat };
	// Only base rows need the saved flavor label. A matching variant
	// already has a localized catalog entry.
	if (
		info?._type !== "Object" ||
		(info.unpreservedItemId != null && info.unpreservedItemId !== "") ||
		!("preservedParentSheetIndex" in item)
	)
		return {};
	const ingredient = item.preservedParentSheetIndex;
	if (ingredient == null || ingredient === "" || ingredient === "-1") return {};
	if (
		typeof item.name !== "string" ||
		item.name === "" ||
		item.name === info.name
	)
		return {};
	return { displayNameFormat: item.name };
}
