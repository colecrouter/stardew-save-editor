import { expect, it, vi } from "vitest";

import { readLocations } from "../../src/lib/editor/locations/inspection.ts";
import { rulesForSavedFarm } from "../../src/lib/editor/locations/map-rules.ts";
import { loadFarmMap } from "../../src/lib/editor/locations/map.ts";
import { tinyEditorFixture } from "../helpers/editor-document.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";

it.each(["0", "1", "2", "3", "4", "5", "6", "MeadowlandsFarm"])(
	"loads the published map and placement rules for farm layout %s",
	async (layout) => {
		const save = tinyEditorFixture();
		save.SaveGame.whichFarm = layout;
		save.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
		const name = readLocations(save, testItemMetadata)[0]?.farmMap;
		if (name === undefined) throw new Error(`Missing farm map for ${layout}`);

		// Fetch the real static assets so an omitted sheet or layout fails
		// here. Both the raster and placement masks must be usable.
		// Emulate selector parsing on supported browsers before :has() support.
		// oxlint-disable-next-line typescript/unbound-method -- The mock calls the original with the same receiver.
		const selectAll = Element.prototype.querySelectorAll;
		const selectors = vi.spyOn(Element.prototype, "querySelectorAll");
		selectors.mockImplementation(function (this: Element, selector: string) {
			if (selector.includes(":has("))
				throw new DOMException(selector, "SyntaxError");
			return selectAll.call(this, selector);
		});
		const map = await loadFarmMap(name, new AbortController().signal).finally(
			() => selectors.mockRestore(),
		);
		expect(map.canvas.width).toBe(map.width * map.tileSize);
		expect(map.canvas.height).toBe(map.height * map.tileSize);
		expect(map.diggable.size).toBeGreaterThan(0);
		expect(map.buildable.size).toBeGreaterThan(0);
		expect(map.placement.size).toBeLessThan(map.width * map.height);
	},
);

it.each([
	["0", "Farm_GreenhouseMoved"],
	["3", "Farm_Mining_GreenhouseMoved"],
	["4", "Farm_Combat_GreenhouseMoved"],
	["5", "Farm_FourCorners_GreenhouseMoved"],
	["1", "Farm_Fishing"],
	["MeadowlandsFarm", "Farm_Ranching"],
])(
	"loads the saved greenhouse map for farm layout %s",
	async (layout, expected) => {
		const save = tinyEditorFixture();
		save.SaveGame.whichFarm = layout;
		save.SaveGame.locations = [
			{ $type: "StardewValley.Farm", name: "Farm", greenhouseMoved: true },
		];
		const name = readLocations(save, testItemMetadata)[0]?.farmMap;
		expect(name).toBe(expected);
		if (name === undefined) throw new Error("Missing farm map");
		const map = await loadFarmMap(name, new AbortController().signal);
		// The raster should load with the exact same masks used by direct commands.
		expect(map.diggable).toBe(rulesForSavedFarm(save, 0)?.diggable);
		expect(map.canvas.width).toBe(map.width * map.tileSize);
	},
);

it("starts distinct tilesheet requests together for a composed map", async () => {
	// Hold every PNG response until the loader has requested the whole batch.
	// The composed map references paths and the outdoor sheet twice.
	const release = Promise.withResolvers<void>();
	const requested: string[] = [];
	const realFetch = window.fetch.bind(window);
	const fetchSpy = vi
		.spyOn(window, "fetch")
		.mockImplementation(async (input, init) => {
			if (typeof input === "string" && input.endsWith(".png")) {
				requested.push(input);
				await release.promise;
			}
			return realFetch(input, init);
		});
	const controller = new AbortController();
	const result = loadFarmMap("Farm_GreenhouseMoved", controller.signal);

	try {
		await vi.waitFor(() => expect(new Set(requested).size).toBe(4));
		release.resolve();
		await result;
		expect(requested).toHaveLength(4);
	} finally {
		// Release the intercepted requests even if the concurrency assertion fails.
		controller.abort();
		release.resolve();
		await result.catch(() => {});
		fetchSpy.mockRestore();
	}
});
