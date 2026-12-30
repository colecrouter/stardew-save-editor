import { frenchTable } from "$lib/i18n/resources.svelte.ts";

// The source wiki introductions remain available for unknown or untranslated villagers.
export const villagerDescriptions = frenchTable<ReadonlyMap<string, string>>(
	async () => {
		const { default: descriptions } = await import("./translations/fr.json");
		return new Map(Object.entries(descriptions));
	},
	new Map(),
);
