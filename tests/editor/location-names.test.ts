import { get } from "svelte/store";
import { expect, it } from "vitest";

import {
	displayLocationName,
	locationNames,
} from "$lib/editor/locations/location-names.ts";
import { activeLanguage } from "$lib/i18n/active-language.ts";

it("uses the active language with English and saved ID fallbacks", () => {
	const label = (id: string) => displayLocationName(id, get(locationNames));
	try {
		activeLanguage.set("fr");
		expect(label("Beach")).toBe("Plage de Pélican");
		// The French fixture deliberately omits this location.
		expect(label("BusStop")).toBe("Bus Stop");
		for (const id of ["Mod.Beach", "Beach_123", "constructor", "__proto__"]) {
			expect(label(id)).toBe(id);
		}
		activeLanguage.set("en");
		expect(label("Beach")).toBe("Pelican Beach");
	} finally {
		activeLanguage.set("en");
	}
});
