import { localizedTable } from "$lib/i18n/resources.svelte.ts";

// The diagnostic model retains the source name and description.
export const achievementText = localizedTable(
	{
		fr: async () => (await import("$resources/achievement-text-fr")).default,
	},
	{},
);
