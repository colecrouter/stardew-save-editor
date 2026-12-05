import { expect, it } from "vitest";

import { readLocations } from "../../src/lib/editor/locations/inspection.ts";
import { loadFarmMap } from "../../src/lib/editor/locations/map.ts";
import { tinyEditorFixture } from "../helpers/editor-document.ts";

it.each(["0", "1", "2", "3", "4", "5", "6", "MeadowlandsFarm"])(
	"loads the published map and placement rules for farm layout %s",
	async (layout) => {
		const save = tinyEditorFixture();
		save.SaveGame.whichFarm = layout;
		save.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
		const name = readLocations(save)[0]?.farmMap;
		if (name === undefined) throw new Error(`Missing farm map for ${layout}`);

		// Fetch the real static assets so an omitted sheet or layout fails
		// here. Both the raster and placement masks must be usable.
		const map = await loadFarmMap(name, new AbortController().signal);
		expect(map.canvas.width).toBe(map.width * map.tileSize);
		expect(map.canvas.height).toBe(map.height * map.tileSize);
		expect(map.diggable.size).toBeGreaterThan(0);
		expect(map.buildable.size).toBeGreaterThan(0);
		expect(map.placement.size).toBeLessThan(map.width * map.height);
	},
);
