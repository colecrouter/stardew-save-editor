import { buildItemCatalog } from "$lib/editor/inventory/item-catalog.ts";
import { itemConstructionResource } from "$lib/editor/inventory/item-construction.svelte.ts";

// Specs that exercise synchronous factory behavior resolve the game defaults
// first, independently of the production picker module's loading lifecycle.
export const { catalogEntries, createCatalogItem, searchCatalog } =
	buildItemCatalog(await itemConstructionResource.defaultsPromise);
