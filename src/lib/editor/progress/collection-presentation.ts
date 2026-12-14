import type { ItemMetadata } from "../inventory/item-metadata.svelte.ts";
import {
	readItemVisual,
	resolveItemMetadata,
} from "../inventory/item-presentation.ts";

/** Collection keys identify objects, not arbitrary inventory variants. Resolve
 * display hints without creating items or interpreting imported extension data. */
export function collectionPresentation(
	id: string,
	catalog: ItemMetadata | undefined,
) {
	const object = { $type: "StardewValley.Object" as const, itemId: id };
	const info = resolveItemMetadata(object, catalog);
	return {
		// The catalog's lookup name matches the labels elsewhere in the English editor.
		name: info?.name,
		visual: readItemVisual(object, catalog, info),
	};
}
