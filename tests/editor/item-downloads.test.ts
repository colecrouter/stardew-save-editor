import { expect, it, vi } from "vitest";

import { ItemDescriptions } from "$lib/editor/inventory/item-descriptions.svelte.ts";
import { ItemNames } from "$lib/editor/inventory/item-names.svelte.ts";

// Track which localized modules are evaluated, including failed imports.
const downloads = vi.hoisted(() => ({
	names: vi.fn<() => void>(),
	descriptions: vi.fn<() => void>(),
}));
vi.mock("../fixtures/item-names-en.json", () => {
	downloads.names();
	throw new Error("offline");
});
vi.mock("../fixtures/item-descriptions-en.json", () => {
	downloads.descriptions();
	throw new Error("offline");
});

it("loads French independently and reports failed downloads", async () => {
	const language = { current: "fr" } as const;
	const names = await new ItemNames(language).promise;
	const descriptions = await new ItemDescriptions(language).promise;
	expect(names["Object\t388\tWood"]).toBe("Bois");
	expect(descriptions.get("Object\t388\tWood")).toBe(
		"Description du bois de test.",
	);
	expect(downloads.names).not.toHaveBeenCalled();
	expect(downloads.descriptions).not.toHaveBeenCalled();

	// Both catalog owners pass the import failure to their presentation boundary.
	await expect(new ItemNames({ current: "en" }).promise).rejects.toBeInstanceOf(
		Error,
	);
	await expect(
		new ItemDescriptions({ current: "en" }).promise,
	).rejects.toBeInstanceOf(Error);
	expect(downloads.names).toHaveBeenCalledOnce();
	expect(downloads.descriptions).toHaveBeenCalledOnce();
});
