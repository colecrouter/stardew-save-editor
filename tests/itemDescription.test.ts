import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { itemDescriptionKey } from "$lib/editor/inventory/item-description-key.ts";
import { itemDescriptionsResource } from "$lib/editor/inventory/item-descriptions.ts";

import { testItemMetadata } from "./helpers/item-metadata.ts";

describe("item descriptions", () => {
	it("shares the optional catalog and resolves the fixture text by existing item identity", async () => {
		const request = itemDescriptionsResource.promise;
		expect(itemDescriptionsResource.promise).toBe(request);
		const descriptions = await request;
		// Effect and Svelte consume exactly the same decoded lookup.
		expect(await Effect.runPromise(itemDescriptionsResource.load)).toBe(
			descriptions,
		);
		const leek = testItemMetadata.byName.get("Leek");
		const wine = testItemMetadata.byName.get("Blueberry Wine");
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
		const descriptions = await itemDescriptionsResource.promise;
		const first = testItemMetadata.objects.get("176");
		const second = testItemMetadata.objects.get("180");
		if (!first || !second) throw new Error("Expected both egg variants");
		expect(first.name).toBe(second.name);
		// Match the text to its item ID so swapped descriptions also fail.
		expect(descriptions.get(itemDescriptionKey(first))).toBe(
			"Fixture white egg description.",
		);
		expect(descriptions.get(itemDescriptionKey(second))).toBe(
			"Fixture brown egg description.",
		);
	});

	it("keeps absent descriptions unavailable", async () => {
		const descriptions = await itemDescriptionsResource.promise;
		const salmon = testItemMetadata.byName.get("Smoked Salmon");
		if (!salmon) throw new Error("Expected smoked salmon metadata");
		expect(descriptions.get(itemDescriptionKey(salmon))).toBeUndefined();
	});
});
