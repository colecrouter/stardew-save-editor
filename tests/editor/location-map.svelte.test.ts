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
import { rulesForMap } from "../helpers/farm-map-rules.ts";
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

// Verify the exact lookup for each saved ID. The raster cases below own
// canvas behavior; layout IDs can share a synthetic image module.
it.each([
	["0", "Farm"],
	["1", "Farm_Fishing"],
	["2", "Farm_Foraging"],
	["3", "Farm_Mining"],
	["4", "Farm_Combat"],
	["5", "Farm_FourCorners"],
	["6", "Farm_Island"],
	["MeadowlandsFarm", "Farm_Ranching"],
])("selects the map key for farm layout %s", (layout, expected) => {
	const save = tinyEditorFixture();
	save.SaveGame.whichFarm = layout;
	save.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
	expect(readLocations(save, testItemMetadata)[0]?.farmMap).toBe(expected);
});

it.each([
	["0", "Farm_GreenhouseMoved"],
	["3", "Farm_Mining_GreenhouseMoved"],
	["4", "Farm_Combat_GreenhouseMoved"],
	["5", "Farm_FourCorners_GreenhouseMoved"],
	["1", "Farm_Fishing"],
	["MeadowlandsFarm", "Farm_Ranching"],
])(
	"selects the saved greenhouse map key for farm layout %s",
	(layout, expected) => {
		const save = tinyEditorFixture();
		save.SaveGame.whichFarm = layout;
		save.SaveGame.locations = [
			{ $type: "StardewValley.Farm", name: "Farm", greenhouseMoved: true },
		];
		expect(readLocations(save, testItemMetadata)[0]?.farmMap).toBe(expected);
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
	// Rendering uses the same masks as direct editing commands.
	expect(map.diggable).toBe(rulesForMap("Farm")?.diggable);
	expect(map.buildable.size).toBeGreaterThan(0);
	expect(map.placement.size).toBeLessThan(map.width * map.height);
	expect(map.canvas.width).toBe(map.width * map.tileSize);
	expect(map.canvas.height).toBe(map.height * map.tileSize);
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
