import { localizedResource } from "$lib/i18n/resources.svelte.ts";

import { itemDescriptionsResource } from "./item-descriptions.ts";

// Keep the shared data requests usable from Effect without a Svelte context.
export const useItemDescriptions = localizedResource((language) =>
	itemDescriptionsResource.forLanguage(language),
);
