import { itemMetadataResource } from "$lib/editor/inventory/item-metadata.svelte.ts";

// Direct projection tests opt into the same catalog snapshot as an open editor.
export const testItemMetadata = await itemMetadataResource.promise;
