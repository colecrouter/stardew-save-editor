import { derived } from "svelte/store";

import { activeLanguage } from "../../i18n/active-language.ts";
import { storyQuestsResource } from "./story-quests.ts";

// A language switch clears aliases immediately. Ignore a late response from
// an earlier subscription, and keep saved text usable with older exports.
function frenchText<T extends object>(
	load: () => Promise<Readonly<Record<string, T>>>,
) {
	return derived<typeof activeLanguage, Readonly<Record<string, T>>>(
		activeLanguage,
		(language, publish) => {
			publish({});
			if (language !== "fr") return;
			let current = true;
			void load()
				.then((table) => {
					if (current) publish(table);
				})
				.catch(() => {
					// Missing optional text leaves the original labels in place.
				});
			return () => {
				current = false;
			};
		},
		{},
	);
}
export const questText = frenchText(
	async () => (await import("$resources/quest-text-fr")).default,
);
export const qiText = frenchText(
	async () => (await import("$resources/qi-text-fr")).default,
);
// Match against the source before translating. A custom save may reuse
// a vanilla ID while supplying a different title or objective.
export const questSources = frenchText(async () =>
	Object.fromEntries(await storyQuestsResource.promise),
);
