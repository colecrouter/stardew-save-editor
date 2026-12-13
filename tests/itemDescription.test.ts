import { describe, expect, it } from "vitest";

import { itemDescriptionKey } from "$lib/editor/inventory/item-description-key.ts";
import { itemDescriptionsResource } from "$lib/editor/inventory/item-descriptions.svelte.ts";
import { ItemData, ObjectData } from "$lib/editor/inventory/ItemData";

describe("item descriptions", () => {
	it("shares the optional catalog and resolves the fixture text by existing item identity", async () => {
		const request = itemDescriptionsResource.load();
		expect(itemDescriptionsResource.load()).toBe(request);
		expect(itemDescriptionsResource.promise).toBe(request);
		const descriptions = await request;
		const leek = ItemData.get("Leek");
		const wine = ItemData.get("Blueberry Wine");
		if (!leek || !wine) throw new Error("Expected vanilla item metadata");
		expect(descriptions.get(itemDescriptionKey(leek))).toBe(
			"Fixture leek description.",
		);
		// Flavored goods take the product's description.
		expect(descriptions.get(itemDescriptionKey(wine))).toBe(
			"Fixture blueberry wine description.",
		);
		expect(leek).not.toHaveProperty("description");
	});

	it("keeps different descriptions for items that share a name", async () => {
		const descriptions = await itemDescriptionsResource.load();
		const first = ObjectData.get("176");
		const second = ObjectData.get("180");
		if (!first || !second) throw new Error("Expected both egg variants");
		expect(first.name).toBe(second.name);
		expect(descriptions.get(itemDescriptionKey(first))).toBeTruthy();
		expect(descriptions.get(itemDescriptionKey(second))).toBeTruthy();
		expect(descriptions.get(itemDescriptionKey(first))).not.toBe(
			descriptions.get(itemDescriptionKey(second)),
		);
	});

	it("keeps absent descriptions unavailable", async () => {
		const descriptions = await itemDescriptionsResource.load();
		const salmon = ItemData.get("Smoked Salmon");
		if (!salmon) throw new Error("Expected smoked salmon metadata");
		expect(descriptions.get(itemDescriptionKey(salmon))).toBeUndefined();
	});
});
