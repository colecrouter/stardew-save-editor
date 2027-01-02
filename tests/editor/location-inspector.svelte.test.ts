import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { farmSeedsResource } from "../../src/lib/editor/locations/farm-seeds.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { buildingSpritesResource } from "../../src/lib/ui/art/building-sprites.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import LocationHarness from "./LocationHarness.svelte";

const mapLoad = vi.hoisted(() => ({
	delay: undefined as Promise<void> | undefined,
}));

// Supply a small map so the test checks the inspector without workspace assets.
vi.mock(import("../../src/lib/editor/locations/map.ts"), () => ({
	loadFarmMap: async () => {
		await mapLoad.delay;
		const canvas = document.createElement("canvas");
		canvas.width = 80;
		canvas.height = 80;
		const mask = new Set<number>();
		return {
			canvas,
			width: 8,
			height: 8,
			tileSize: 10,
			placement: mask,
			buildable: mask,
			diggable: mask,
			water: mask,
			noCrabPots: mask,
			noTrees: mask,
			noGrass: mask,
			noSprinklers: mask,
		};
	},
}));

it.each([360, 1150])(
	"keeps the map frame in place while loading at %ipx",
	async (width) => {
		const save = editorFixture();
		save.SaveGame.whichFarm = "0";
		save.SaveGame.locations = [{ $type: "StardewValley.Farm", name: "Farm" }];
		const opened = await openTestEditor(save, {}, { includeProofs: true });
		const pending = Promise.withResolvers<void>();
		mapLoad.delay = pending.promise;
		const page = render(LocationHarness, { model: opened.model });
		page.container.style.width = `${width}px`;
		try {
			const placeholder = await page.findByText("Loading map…");
			const shortcuts = page.getByText("Keyboard shortcuts");
			const before = placeholder.getBoundingClientRect();
			const shortcutTop = shortcuts.getBoundingClientRect().top;
			expect(before.height).toBeGreaterThan(0);
			pending.resolve();
			const viewport = await page.findByRole("application", {
				name: "Farm map",
			});
			expect(viewport.getBoundingClientRect().toJSON()).toEqual(
				before.toJSON(),
			);
			expect(shortcuts.getBoundingClientRect().top).toBe(shortcutTop);
		} finally {
			pending.resolve();
			mapLoad.delay = undefined;
			page.unmount();
			await opened.close();
		}
	},
);

it("reaches overlapping records by keyboard and returns focus from storage", async () => {
	const save = editorFixture();
	save.SaveGame.whichFarm = "0";
	save.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			objects: [
				{
					key: { X: 4, Y: 4 },
					value: {
						$type: "StardewValley.Objects.Chest",
						name: "Supplies",
						itemId: "130",
						playerChest: true,
						items: [],
					},
				},
				{
					key: { X: 4, Y: 4 },
					value: {
						$type: "StardewValley.Object",
						name: "Stone",
						itemId: "390",
					},
				},
				{
					key: { X: 30, Y: 30 },
					value: { $type: "StardewValley.Object", name: "Unmapped stone" },
				},
			],
			buildings: [
				{
					$type: "StardewValley.Buildings.Building",
					buildingType: "Shed",
					tileX: 4,
					tileY: 4,
					tilesWide: 2,
					tilesHigh: 2,
				},
			],
		},
	];
	const opened = await openTestEditor(save, {}, { includeProofs: true });
	const page = render(LocationHarness, { model: opened.model });
	try {
		const map = await page.findByRole("application", { name: "Farm map" });
		map.focus();
		await fireEvent.keyDown(map, { key: "Enter" });
		const tile = page.getByRole("region", { name: "Tile 4, 4" });
		expect(within(tile).getByRole("button", { name: "Stone" })).toBeTruthy();
		expect(within(tile).getByRole("button", { name: "Shed" })).toBeTruthy();
		expect(page.queryByText("Find a farm building")).toBeNull();
		expect(page.queryByText("Find a placed object")).toBeNull();
		expect(page.getByText("Records without map tiles")).toBeTruthy();

		const presets = page.getByRole("group", { name: "Obstacle presets" });
		const options = within(presets).getAllByRole("button");
		expect(options).toHaveLength(6);
		expect(
			options.every((button) => button.getAttribute("aria-pressed") === "true"),
		).toBe(true);

		// The record chooser focuses the new details. Leaving Storage restores
		// focus to the exact action that opened the selected container.
		await fireEvent.click(
			within(tile).getByRole("button", { name: "Supplies" }),
		);
		const chest = page.getByRole("region", { name: "Supplies" });
		expect(document.activeElement).toBe(chest);
		await fireEvent.click(
			within(chest).getByRole("button", { name: "Open container" }),
		);
		const back = page.getByRole("button", { name: "Back to map" });
		expect(document.activeElement).toBe(back);
		await fireEvent.click(back);
		await waitFor(() => {
			expect(document.activeElement).toBe(
				page.getByRole("button", { name: "Open container" }),
			);
		});
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("selects saved footprints before building art loads and roof tiles after", async () => {
	const catalog = await buildingSpritesResource.promise;
	const pending = Promise.withResolvers<typeof catalog>();
	const ready = vi
		.spyOn(buildingSpritesResource, "ready", "get")
		.mockReturnValue(undefined);
	const request = vi
		.spyOn(buildingSpritesResource, "promise", "get")
		.mockReturnValue(pending.promise);
	const save = editorFixture();
	save.SaveGame.whichFarm = "0";
	save.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			buildings: [
				{
					$type: "StardewValley.Buildings.Building",
					buildingType: "Coop",
					tileX: 1,
					tileY: 4,
					tilesWide: 6,
					tilesHigh: 3,
					humanDoor: { X: 1, Y: 2 },
					animalDoor: { X: 2, Y: 2 },
					indoors: {
						$type: "StardewValley.AnimalHouse",
						uniqueName: "CoopRoof",
					},
				},
			],
		},
	];
	const opened = await openTestEditor(save, {}, { includeProofs: true });
	const page = render(LocationHarness, { model: opened.model });
	try {
		const map = await page.findByRole("application", { name: "Farm map" });
		map.focus();
		await fireEvent.keyDown(map, { key: "Enter" });
		expect(await page.findByRole("region", { name: "Coop" })).toBeTruthy();
		expect(
			page.container.querySelector(
				'[data-world-art="building"][data-world-name="Coop"]',
			),
		).toBeNull();

		// Pressing Enter above the footprint selects the tile while the roof
		// is unavailable, then selects the building once art arrives.
		map.focus();
		await fireEvent.keyDown(map, { key: "ArrowUp" });
		await fireEvent.keyDown(map, { key: "Enter" });
		expect(page.queryByRole("region", { name: "Coop" })).toBeNull();
		ready.mockReturnValue(catalog);
		pending.resolve(catalog);
		await waitFor(() =>
			expect(
				page.container.querySelector(
					'[data-world-art="building"][data-world-name="Coop"]',
				),
			).toBeTruthy(),
		);
		map.focus();
		await fireEvent.keyDown(map, { key: "Enter" });
		const tools = within(page.getByRole("group", { name: "Map edit tools" }));
		expect(page.getByRole("region", { name: "Coop" })).toBeTruthy();
		expect(
			page.getByText("Tile 4, 3", { selector: ".selection-chip" }),
		).toBeTruthy();
		expect(
			tools.getByRole("button", { name: "Move" }).hasAttribute("disabled"),
		).toBe(false);
		expect(
			tools.getByRole("button", { name: "Copy" }).hasAttribute("disabled"),
		).toBe(false);
	} finally {
		request.mockRestore();
		ready.mockRestore();
		page.unmount();
		await opened.close();
	}
});

it("switches placement previews with one active catalog choice", async () => {
	const catalog = await farmSeedsResource.promise;
	const seeds = Promise.withResolvers<typeof catalog>();
	const seedRequest = vi
		.spyOn(farmSeedsResource, "promise", "get")
		.mockReturnValue(seeds.promise);
	const save = editorFixture();
	const opened = await openTestEditor(save);
	const page = render(LocationHarness, { model: opened.model });
	try {
		const map = await page.findByRole("application", { name: "Farm map" });
		map.focus();
		await fireEvent.keyDown(map, { key: "Enter" });
		const tools = within(page.getByRole("group", { name: "Map edit tools" }));
		expect(seedRequest).not.toHaveBeenCalled();
		await fireEvent.click(tools.getByRole("button", { name: "Place" }));
		const panel = within(page.getByRole("region", { name: "Place" }));

		// The seed section can be pending while the other tools remain usable.
		expect(panel.getByText("Loading seeds…")).toBeTruthy();
		await fireEvent.click(panel.getByRole("button", { name: "Oak Bench" }));
		await fireEvent.click(panel.getByRole("button", { name: "Rotate" }));
		expect(panel.getByText("90°")).toBeTruthy();
		const woodFloor = panel.getByRole("button", { name: "Wood Floor" });
		// The synthetic crop differs from the vanilla origin, so this checks
		// that the browser uses the fixture even with local resources present.
		expect(
			window.getComputedStyle(woodFloor.querySelector(".sprite") ?? woodFloor)
				.backgroundPosition,
		).toBe("-16px -32px");
		await fireEvent.click(woodFloor);
		expect(panel.queryByRole("button", { name: "Rotate" })).toBeNull();
		expect(panel.getByText("Place flooring")).toBeTruthy();
		await fireEvent.click(
			panel.getByRole("button", { name: /Oak · Plant tree seed/ }),
		);
		expect(panel.queryByText("Place flooring")).toBeNull();
		expect(panel.getByText("0 to place.")).toBeTruthy();

		seeds.resolve(catalog);
		const seed = await panel.findByRole("button", {
			name: /Fixture seed 472 · Plant/,
		});
		await fireEvent.click(seed);

		// A Place selection belongs to that palette, so Ground keeps Till.
		await fireEvent.click(tools.getByRole("button", { name: "Ground" }));
		const ground = within(page.getByRole("region", { name: "Ground" }));
		expect(
			within(ground.getByRole("group", { name: "Ground action" }))
				.getByRole("button", { name: "Till" })
				.getAttribute("aria-pressed"),
		).toBe("true");
	} finally {
		seedRequest.mockRestore();
		page.unmount();
		await opened.close();
	}
});

it("keeps the keyboard cursor on its saved tile while map announcements change language", async () => {
	const save = editorFixture();
	save.SaveGame.whichFarm = "0";
	save.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			objects: [
				{
					key: { X: 4, Y: 4 },
					value: { $type: "StardewValley.Object", itemId: "388", name: "Wood" },
				},
				{
					key: { X: 5, Y: 4 },
					value: {
						$type: "StardewValley.Object",
						// An unresolved ID keeps its saved name in every language.
						itemId: "mod.unknown",
						name: "Unknown object",
					},
				},
			],
			terrainFeatures: [
				{
					key: { X: 6, Y: 4 },
					value: { $type: "StardewValley.TerrainFeatures.Grass" },
				},
			],
		},
	];
	const opened = await openTestEditor(save);
	const page = render(LocationHarness, { model: opened.model });
	try {
		const map = await page.findByRole("application", { name: "Farm map" });
		map.focus();
		await page.findByText("Tile 4, 4. Wood.");
		await activeLanguage.activate("fr");
		await page.findByText("Case 4, 4. Bois.");
		expect(page.getByRole("combobox", { name: "Lieu" })).toBeTruthy();
		expect(page.getByRole("application", { name: "Carte de la ferme" })).toBe(
			map,
		);
		expect(page.getByRole("button", { name: "Zoom avant" })).toBeTruthy();
		expect(document.activeElement).toBe(map);

		// A custom name that looks exactly like a generated fallback still
		// belongs to the save. The adjacent terrain has an editor caption.
		await fireEvent.keyDown(map, { key: "ArrowRight" });
		await page.findByText("Case 5, 4. Unknown object.");
		await fireEvent.keyDown(map, { key: "ArrowRight" });
		await page.findByText("Case 6, 4. Herbe.");
		await activeLanguage.activate("en");
		await page.findByText("Tile 6, 4. Grass.");
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});

it("keeps the placement choice and search draft when the building catalog changes language", async () => {
	const opened = await openTestEditor(editorFixture());
	const page = render(LocationHarness, { model: opened.model });
	try {
		const map = await page.findByRole("application", { name: "Farm map" });
		map.focus();
		await fireEvent.keyDown(map, { key: "Enter" });
		const tools = within(page.getByRole("group", { name: "Map edit tools" }));
		await fireEvent.click(tools.getByRole("button", { name: "Place" }));
		const panel = within(page.getByRole("region", { name: "Place" }));
		const search = panel.getByRole("searchbox", {
			name: "Search placeable objects",
		});
		const coop = panel.getByRole("button", { name: "Coop" });
		await fireEvent.click(coop);
		await activeLanguage.activate("fr");
		expect(
			await panel.findByRole("button", { name: "Poulailler", pressed: true }),
		).toBe(coop);

		// A translated search may hide its own selection on return to English.
		// Clearing the draft should reveal the same selected building type.
		await fireEvent.input(search, { target: { value: "Poulailler" } });
		expect(
			panel.getByRole("button", { name: "Poulailler", pressed: true }),
		).toBe(coop);
		await activeLanguage.activate("en");
		await page.findByRole("application", { name: "Farm map" });
		expect(panel.getByDisplayValue("Poulailler")).toBe(search);
		await fireEvent.input(search, { target: { value: "" } });
		expect(
			await panel.findByRole("button", { name: "Coop", pressed: true }),
		).toBeTruthy();
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
