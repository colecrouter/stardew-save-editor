import {
	buildItemCatalog,
	itemConstructionResource,
} from "$lib/editor/inventory/item-construction.svelte.ts";
import * as factory from "$lib/editor/inventory/item-factory.ts";
import { itemMetadataResource } from "$lib/editor/inventory/item-metadata.svelte.ts";

// Factory specs resolve both inputs independently of the production picker lifecycle.
const [metadata, { defaults }] = await Promise.all([
	itemMetadataResource.promise,
	itemConstructionResource.indoorItemsPromise,
]);
export const { catalogChoices, createCatalogItem, searchCatalog } =
	buildItemCatalog(metadata, defaults, factory);
