import type { ItemInformation } from "$types/items";

/** Use the same tab-separated identity as the extractor. The name distinguishes
 * flavored variants with one type and game ID, while IDs disambiguate names. */
export function itemDescriptionKey(
	item: Pick<ItemInformation, "_type" | "_key" | "name">,
) {
	return `${item._type}\t${item._key}\t${item.name}`;
}
