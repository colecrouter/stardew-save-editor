import { localizedTable } from "$lib/i18n/resources.svelte.ts";

import { storyQuestsResource } from "./story-quests.ts";

export const questText = localizedTable(
	{
		fr: async () => (await import("$resources/quest-text-fr")).default,
	},
	{},
);
export type QiText = typeof import("$resources/qi-text-fr").default;
export const qiText = localizedTable(
	{
		fr: async () => (await import("$resources/qi-text-fr")).default,
	},
	{},
);
// Match against the source before translating. A custom save may reuse
// a vanilla ID while supplying a different title or objective.
export const questSources = localizedTable(
	{
		fr: async () => Object.fromEntries(await storyQuestsResource.promise),
	},
	{},
);
