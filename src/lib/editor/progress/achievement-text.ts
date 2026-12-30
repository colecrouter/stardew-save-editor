import { frenchTable } from "$lib/i18n/resources.svelte.ts";

// The diagnostic model retains the source name and description.
export const achievementText = frenchTable(
	async () => (await import("$resources/achievement-text-fr")).default,
	{},
);
