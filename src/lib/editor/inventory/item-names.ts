import { derived } from "svelte/store";

import { activeLanguage } from "$lib/i18n/active-language.ts";
import { ResourceRequest } from "$lib/shared/resource-request.ts";

type Names = Readonly<Record<string, string>>;
export const englishItemNames = new ResourceRequest<Names>(() =>
	import("$resources/item-names-en").then((module) => module.default),
);
const french = new ResourceRequest<Names>(() =>
	import("$resources/item-names-fr").then((module) => module.default),
);

// Only mounted inventory views request names. Drop late publications when the
// user changes language or leaves Inventory while the import is in flight.
export const itemNames = derived<typeof activeLanguage, Names>(
	activeLanguage,
	(language, publish) => {
		let current = true;
		publish({});
		void englishItemNames.promise
			.catch(() => ({}))
			.then((base) => {
				if (current) publish(base);
				if (current && language === "fr") {
					void french.promise
						.then((translated) => {
							if (current) publish({ ...base, ...translated });
						})
						.catch(() => {
							// English and the item's original label remain usable offline.
						});
				}
			});
		return () => {
			current = false;
		};
	},
	{},
);

// Saved labels can use the internal name or the official English name.
// Keep custom text intact even when its item ID matches a vanilla record.
export function displayItemName(
	item: { name: string; descriptionKey?: string | undefined },
	names: Names,
	english: Names | undefined = englishItemNames.ready,
) {
	const key = item.descriptionKey;
	if (key === undefined) return item.name;
	const translated = names[key];
	if (translated === undefined) return item.name;

	// Older notes can carry their number in the saved name. Translate the
	// base label while keeping that identifier visible and out of the catalog.
	if (key === "Object\t79\tSecret Note") {
		const numbered = /^Secret Note(\s*#\s*\d+)$/.exec(item.name);
		if (numbered) return translated + (numbered[1] ?? "");
	}

	return key.endsWith(`\t${item.name}`) || english?.[key] === item.name
		? translated
		: item.name;
}
