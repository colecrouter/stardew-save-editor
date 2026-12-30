import { derived, fromStore } from "svelte/store";

import type buildingText from "$resources/building-text-fr";

import { activeLanguage } from "../../../i18n/active-language.ts";

// A switch back to English clears the catalog immediately, even if the
// French request is still in flight. Older exports may omit it altogether.
const catalog = fromStore(
	derived<typeof activeLanguage, typeof buildingText | undefined>(
		activeLanguage,
		(language, publish) => {
			publish(undefined);
			if (language !== "fr") return;
			let current = true;
			void import("$resources/building-text-fr")
				.then(({ default: table }) => {
					if (current) publish(table);
				})
				.catch(() => {
					// Continue using the saved type and original guidance when offline.
				});
			return () => {
				current = false;
			};
		},
		undefined,
	),
);

// Unknown and modded keys, including names inherited from Object, must
// remain visible verbatim. These labels never become command arguments.
function lookup(
	table: Readonly<Record<string, string>> | undefined,
	key: string,
	fallback: string,
) {
	return table && Object.hasOwn(table, key)
		? (table[key] ?? fallback)
		: fallback;
}
// Data/Buildings uses a literal English name for the farmhouse in both
// fields. Use the editor's existing translation for this one vanilla key.
const labels = $derived({ farmhouse: "Farmhouse" });
export function buildingName(key: string) {
	if (key === /* @wc-ignore */ "Farmhouse") return labels.farmhouse;
	return lookup(catalog.current?.buildings, key, key);
}
export function animalType(key: string) {
	return lookup(catalog.current?.animals, key, key);
}
export function buildingDescription(key: string, fallback: string) {
	if (key === /* @wc-ignore */ "Farmhouse" && fallback === key)
		return labels.farmhouse;
	return lookup(catalog.current?.descriptions, key, fallback);
}
