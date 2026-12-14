import {
	afterEach,
	beforeEach,
	expect,
	it,
	type MockInstance,
	vi,
} from "vitest";

import { farmMapArtResource } from "../../src/lib/editor/locations/farm-map-art.ts";
import { readLocations } from "../../src/lib/editor/locations/inspection.ts";
import { loadFarmMap } from "../../src/lib/editor/locations/map.ts";
import { tinyEditorFixture } from "../helpers/editor-document.ts";
import { rulesForSavedFarm } from "../helpers/farm-map-rules.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";

// The synthetic layout modules exercise the same imports and renderer as
// production. Only the PNG requests are stubbed with small colored sheets.
let fetchAsset: MockInstance<typeof window.fetch>;
let fixtureFetch: typeof window.fetch;
beforeEach(() => {
	const sheet = document.createElement("canvas");
	sheet.width = 16;
	sheet.height = 16;
	const context = sheet.getContext("2d");
	if (context === null) throw new Error("Cannot draw the sample sheet");
	context.fillStyle = "#123456";
	context.fillRect(0, 0, 16, 16);
	const png = sheet.toDataURL();
	context.fillStyle = "#789abc";
	context.fillRect(0, 0, 16, 16);
	const overlay = sheet.toDataURL();
	const originalFetch = window.fetch.bind(window);
	fixtureFetch = (input, init) =>
		originalFetch(
			typeof input === "string" && input.endsWith(".png")
				? input.endsWith("/four.png")
					? overlay
					: png
				: input,
			init,
		);
	fetchAsset = vi.spyOn(window, "fetch").mockImplementation(fixtureFetch);
});
afterEach(() => fetchAsset.mockRestore());

it.each(["0", "1", "2", "3", "4", "5", "6", "MeadowlandsFarm"])(
	"loads the sample map and placement rules for farm layout %s",
	async (layout) => {
		const save = tinyEditorFixture();
		save.SaveGame.whichFarm = layout;
		save.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
		const name = readLocations(save, testItemMetadata)[0]?.farmMap;
		if (name === undefined) throw new Error(`Missing farm map for ${layout}`);

		const map = await loadFarmMap(name, new AbortController().signal);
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
	// The sample references one sheet twice to check request deduplication.
	const release = Promise.withResolvers<void>();
	const requested: string[] = [];
	const realFetch = fixtureFetch;
	fetchAsset.mockImplementation(async (input, init) => {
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
	}
});

it("draws the ordered layers from a compiled layout and requests only PNGs", async () => {
	const map = await loadFarmMap("Farm", new AbortController().signal);
	const context = map.canvas.getContext("2d");
	if (context === null) throw new Error("Cannot read the sample raster");
	// The overlay replaces the first ground tile. The adjacent one retains
	// its ground sheet, and an empty column stays transparent.
	expect([...context.getImageData(0, 0, 1, 1).data]).toEqual([
		0x78, 0x9a, 0xbc, 255,
	]);
	expect([...context.getImageData(16, 0, 1, 1).data]).toEqual([
		0x12, 0x34, 0x56, 255,
	]);
	expect(context.getImageData(80, 0, 1, 1).data[3]).toBe(0);
	const requests = fetchAsset.mock.calls.map(([input]) =>
		typeof input === "string" ? input.split("/").at(-1) : undefined,
	);
	expect(requests).toHaveLength(4);
	expect(new Set(requests)).toEqual(
		new Set(["one.png", "two.png", "three.png", "four.png"]),
	);
});

it("does not request sheets when a viewport leaves during the shared import", async () => {
	const sample = await farmMapArtResource.load("Farm");
	const pending = Promise.withResolvers<typeof sample>();
	const request = vi
		.spyOn(farmMapArtResource, "load")
		.mockReturnValue(pending.promise);
	const controller = new AbortController();
	try {
		const result = loadFarmMap("Farm", controller.signal);
		controller.abort();
		await expect(result).rejects.toMatchObject({ name: "AbortError" });
		// The caller has already unwound when the shared module becomes ready.
		pending.resolve(sample);
		await pending.promise;
		expect(fetchAsset).not.toHaveBeenCalled();
	} finally {
		pending.resolve(sample);
		request.mockRestore();
	}
});
