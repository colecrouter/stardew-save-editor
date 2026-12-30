import { derived } from "svelte/store";

import { activeLanguage } from "../../i18n/active-language.ts";

type AwardText = Readonly<
	Record<string, { name: string; description: string }>
>;
// Load translated copy independently of the diagnostic model. A late request
// must not change an English view after the user has switched back.
export const achievementText = derived<typeof activeLanguage, AwardText>(
	activeLanguage,
	(language, publish) => {
		publish({});
		if (language !== "fr") return;
		let current = true;
		void import("$resources/achievement-text-fr")
			.then((module) => {
				if (current) publish(module.default);
			})
			.catch(() => {
				// Original catalog copy remains available offline.
			});
		return () => {
			current = false;
		};
	},
	{},
);
