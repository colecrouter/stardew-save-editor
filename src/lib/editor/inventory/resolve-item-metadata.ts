import type { ItemInformation } from "$types/items";

import { type InventoryValue, isSavedItem } from "./inventory-values.ts";
import { readCatalogItem, resolveCatalogItem } from "./item-identity.ts";
import type { ItemMetadata } from "./item-metadata.ts";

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
