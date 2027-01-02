import { expect, it } from "vitest";

import {
	displayLocationName,
	LocationNames,
} from "$lib/editor/locations/location-names.svelte.ts";

it("uses the active language with saved ID fallbacks", async () => {
	const french = await new LocationNames({ current: "fr" }).promise;
	const label = (id: string) => displayLocationName(id, french);
	expect(label("Beach")).toBe("Plage de Pélican");
	expect(label("BusStop")).toBe("Arrêt de bus");
	for (const id of ["Mod.Beach", "Beach_123", "constructor", "__proto__"]) {
		expect(label(id)).toBe(id);
	}
	expect(
		displayLocationName(
			"Beach",
			await new LocationNames({ current: "en" }).promise,
		),
	).toBe("Pelican Beach");
});
