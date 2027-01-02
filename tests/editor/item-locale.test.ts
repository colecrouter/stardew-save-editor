import { expect, it } from "vitest";

import { searchCatalogChoices } from "$lib/editor/inventory/catalog-search.ts";
import { ItemDescriptions } from "$lib/editor/inventory/item-descriptions.svelte.ts";
import { displayItemName } from "$lib/editor/inventory/item-names.svelte.ts";
import { readItemPresentation } from "$lib/editor/inventory/item-presentation.ts";
import { materials, recipeNames } from "$lib/editor/inventory/name-indexes.ts";
import { readLocations } from "$lib/editor/locations/inspection.ts";
import { compareMap } from "$lib/editor/locations/map-comparison.ts";
import { editorLocale } from "$lib/i18n/locale.ts";

import { editorFixture } from "../helpers/fixtures/document.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";

it("prefers a supported choice and otherwise follows browser order", () => {
	expect(editorLocale(null, ["de", "fr-CA", "en"])).toBe("fr");
	expect(editorLocale("en", ["fr"])).toBe("en");
	expect(editorLocale("xx", ["invalid_tag", "fr"])).toBe("fr");
	expect(editorLocale(null, ["de"])).toBe("en");
});

it("keeps the original choice identity across localized, internal name and ID searches", () => {
	const wood = {
		id: "Wood",
		name: "Wood",
		kind: "Object",
		qualifiedId: "(O)388",
		descriptionKey: "Object\t388\tWood",
	} as const;
	const names = { [wood.descriptionKey]: "Bois" };

	for (const query of ["bois", "Wood", "388"]) {
		expect(searchCatalogChoices(query, "all", [wood], names)[0]).toBe(wood);
	}
	expect(displayItemName(wood, names)).toBe("Bois");
	expect(displayItemName({ ...wood, displayNameFormat: "Custom" }, names)).toBe(
		"Custom",
	);
});

it("disambiguates map families and leaves flavored recipe IDs to their source recipe", () => {
	const names = {
		"BigCraftable\t0\tHouse Plant": "Plante",
		"Furniture\t0\tOak Chair": "Chaise",
		"Furniture\t1376\tHouse Plant": "Plante en pot",
		"Object\t348\tWine": "Vin",
		"Object\t348\tBlueberry Wine": "Vin de myrtille",
	};
	const palette = materials(names);
	expect(palette.get("(BC)0")).toBe("Plante");
	expect(palette.get("(F)0")).toBe("Chaise");
	expect(palette.get("(F)1376")).toBe("Plante en pot");
	expect(recipeNames("fr", names).has("(O)348")).toBe(false);
});

it("keeps French and English descriptions independent", async () => {
	const french = await new ItemDescriptions({ current: "fr" }).promise;
	const english = await new ItemDescriptions({ current: "en" }).promise;
	expect(french.get("Object\t388\tWood")).toBe("Description du bois de test.");
	expect(french.get("Object\t20\tLeek")).toBe(
		"Description du poireau de test.",
	);
	expect(english.get("Object\t388\tWood")).toBe("Fixture wood description.");
});

it("localizes official tool labels and preserves secret note numbers", () => {
	const pan = "Tool\tPan\tPan";
	const note = "Object\t79\tSecret Note";
	const names = { [pan]: "Tamis de cuivre", [note]: "Note secrète" };

	const label = (descriptionKey: string, name: string) =>
		displayItemName({ descriptionKey, name }, names);

	expect(label(pan, "Copper Pan")).toBe("Tamis de cuivre");
	expect(label(pan, "Pan")).toBe("Tamis de cuivre");
	expect(label(pan, "My Pan")).toBe("Tamis de cuivre");
	expect(label(note, "Secret Note")).toBe("Note secrète");
	expect(label(note, "Secret Note #12")).toBe("Note secrète #12");
	expect(label(note, "Secret Note from Sam")).toBe("Note secrète");
});

it("resolves saved item IDs independently of internal names and preserves explicit labels", () => {
	const raw = {
		$type: "StardewValley.Object",
		itemId: "388",
		name: "Saved internal name",
		stack: 1,
	} as const;
	const names = { "Object\t388\tWood": "Bois" };
	const label = (item: typeof raw & { displayNameFormat?: string }) =>
		displayItemName(readItemPresentation(item, testItemMetadata), names);
	expect(label(raw)).toBe("Bois");
	expect(label({ ...raw, displayNameFormat: "My wood" })).toBe("My wood");
	expect(label({ ...raw, displayNameFormat: "[LocalizedText example]" })).toBe(
		"Bois",
	);
	expect(
		displayItemName(
			readItemPresentation({ ...raw, itemId: "mod.unknown" }, testItemMetadata),
			names,
		),
	).toBe(raw.name);
});

it("uses the exact wine ingredient while retaining base metadata for uncatalogued roe", async () => {
	const names = {
		"Object\t348\tWine": "Vin",
		"Object\t348\tBlueberry Wine": "Vin de myrtille",
		"Object\t812\tRoe": "Œufs de poisson",
	};
	const wine = readItemPresentation(
		{
			$type: "StardewValley.Object",
			itemId: "348",
			name: "Blueberry Wine",
			preserve: "Wine",
			preservedParentSheetIndex: "258",
		},
		testItemMetadata,
	);
	expect(displayItemName(wine, names)).toBe("Vin de myrtille");
	expect(wine.visual?.sheet).toBe("Objects_2.png");
	const descriptions = await new ItemDescriptions({ current: "fr" }).promise;
	expect(descriptions.get(wine.descriptionKey ?? "")).toBe(
		"Description du vin de myrtille de test.",
	);
	const roe = readItemPresentation(
		{
			$type: "StardewValley.Object",
			itemId: "812",
			name: "Mystery Roe",
			preserve: "Roe",
			preservedParentSheetIndex: "mod.fish",
		},
		testItemMetadata,
	);
	expect(roe.descriptionKey).toBe("Object\t812\tRoe");
	expect(roe.visual).toBeDefined();
	expect(displayItemName(roe, names)).toBe("Mystery Roe");
});

it("retains the saved number on a translated journal scrap", () => {
	const key = "Object\t842\tJournal Scrap";
	expect(
		displayItemName(
			{ name: "Journal Scrap #3", descriptionKey: key },
			{ [key]: "Page de journal" },
		),
	).toBe("Page de journal #3");
});

it("keeps the same literal object label on the map and in its removal summary", () => {
	const original = editorFixture();
	original.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			objects: [
				{
					key: { X: 4, Y: 4 },
					value: {
						$type: "StardewValley.Object",
						name: "Wood",
						itemId: "388",
						displayNameFormat: "My wood",
					},
				},
			],
		},
	];
	const names = { "Object\t388\tWood": "Bois" };
	const object = readLocations(original, testItemMetadata)[0]?.objects[0];
	const before = compareMap(original, editorFixture(), testItemMetadata).find(
		(change) => change.map?.layer === "object",
	)?.map?.before;
	if (!object || before?.kind !== "item")
		throw new Error("Expected a placed object and its removal");
	expect(displayItemName(object, names)).toBe("My wood");
	expect(displayItemName(before, names)).toBe("My wood");
});
