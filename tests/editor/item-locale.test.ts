import { expect, it } from "vitest";

import { searchCatalogChoices } from "$lib/editor/inventory/catalog-search.ts";
import { itemDescriptionsResource } from "$lib/editor/inventory/item-descriptions.ts";
import { displayItemName } from "$lib/editor/inventory/item-names.ts";
import { editorLocale } from "$lib/i18n/locale.ts";

it("uses the first supported browser language unless the URL overrides it", () => {
	const url = new URL("https://example.org/editor/calendar");
	expect(editorLocale(url, ["de", "fr-CA", "en"])).toBe("fr");
	url.searchParams.set("lang", "en");
	expect(editorLocale(url, ["fr"])).toBe("en");
	url.searchParams.set("lang", "xx");
	expect(editorLocale(url, ["fr"])).toBe("fr");
	expect(editorLocale(url, ["de"])).toBe("en");
});

it("keeps the original choice identity across French, English and ID searches", () => {
	const wood = {
		id: "Wood",
		name: "Wood",
		kind: "Object",
		qualifiedId: "(O)388",
		descriptionKey: "Object\t388\tWood",
	} as const;
	const names = { [wood.descriptionKey]: "Bois" };
	const english = { [wood.descriptionKey]: "Timber" };
	for (const query of ["bois", "Wood", "Timber", "388"]) {
		expect(
			searchCatalogChoices(query, "all", [wood], names, "fr", english)[0],
		).toBe(wood);
	}
	expect(displayItemName(wood, names)).toBe("Bois");
	expect(displayItemName({ ...wood, name: "Custom" }, names)).toBe("Custom");
});

it("fills gaps in a French catalog from English without altering the English lookup", async () => {
	const french = await itemDescriptionsResource.forLanguage("fr");
	const english = await itemDescriptionsResource.forLanguage("en");
	expect(french.get("Object\t388\tWood")).toBe("Description du bois de test.");
	expect(french.get("Object\t20\tLeek")).toBe("Fixture leek description.");
	expect(english.get("Object\t388\tWood")).toBe("Fixture wood description.");
});

it("localizes official tool labels and preserves secret note numbers", () => {
	const pan = "Tool\tPan\tPan";
	const note = "Object\t79\tSecret Note";
	const names = { [pan]: "Tamis de cuivre", [note]: "Note secrète" };
	const english = { [pan]: "Copper Pan", [note]: "Secret Note" };
	const label = (descriptionKey: string, name: string) =>
		displayItemName({ descriptionKey, name }, names, english);

	expect(label(pan, "Copper Pan")).toBe("Tamis de cuivre");
	expect(label(pan, "Pan")).toBe("Tamis de cuivre");
	expect(label(pan, "My Pan")).toBe("My Pan");
	expect(label(note, "Secret Note")).toBe("Note secrète");
	expect(label(note, "Secret Note #12")).toBe("Note secrète #12");
	expect(label(note, "Secret Note from Sam")).toBe("Secret Note from Sam");
});
