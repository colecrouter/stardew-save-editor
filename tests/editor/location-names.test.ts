import { expect, it } from "vitest";

import {
	displayLocationName,
	locationNames,
} from "$lib/editor/locations/location-names.ts";

it("uses the active language with English and saved ID fallbacks", async () => {
	const french = await locationNames.forLanguage("fr");
	const label = (id: string) => displayLocationName(id, french);
	expect(label("Beach")).toBe("Plage de Pélican");
	// The French fixture deliberately omits this location.
	expect(label("BusStop")).toBe("Bus Stop");
	for (const id of ["Mod.Beach", "Beach_123", "constructor", "__proto__"]) {
		expect(label(id)).toBe(id);
	}
	expect(
		displayLocationName("Beach", await locationNames.forLanguage("en")),
	).toBe("Pelican Beach");
});
