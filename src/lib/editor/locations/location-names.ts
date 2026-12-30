import { derived } from "svelte/store";

import { activeLanguage } from "$lib/i18n/active-language.ts";
import english from "$resources/location-names-en";
import french from "$resources/location-names-fr";

type Names = Readonly<Record<string, string>>;

// Event venues have editorial English captions of their own. Let that adapter
// distinguish a missing translation from an English fallback.
export const frenchLocationNames: Names = french;

// These small tables use the save's location keys. Merge once so switching
// languages never leaves a partially translated map or changes a selection.
const translated: Names = { ...english, ...french };
export const locationNames = derived(activeLanguage, (language) =>
	language === "fr" ? translated : english,
);

// Only exact vanilla IDs are safe to resolve. A mod or player can supply
// arbitrary names, including inherited JavaScript property names.
export function displayLocationName(id: string, names: Names): string {
	return Object.hasOwn(names, id) ? (names[id] ?? id) : id;
}
