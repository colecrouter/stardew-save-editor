import { buildItemCatalog } from "$lib/editor/inventory/item-catalog.ts";
import { itemConstructionResource } from "$lib/editor/inventory/item-construction.svelte.ts";
import { itemMetadataResource } from "$lib/editor/inventory/item-metadata.svelte.ts";

// Factory specs resolve both inputs independently of the production picker lifecycle.
const [metadata, defaults] = await Promise.all([
	itemMetadataResource.promise,
	itemConstructionResource.defaultsPromise,
]);
export const { catalogEntries, createCatalogItem, searchCatalog } =
	buildItemCatalog(metadata, defaults);
