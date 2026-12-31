import { expect, it, vi } from "vitest";

import { ItemDescriptions } from "$lib/editor/inventory/item-descriptions.svelte.ts";
import { ItemNames } from "$lib/editor/inventory/item-names.svelte.ts";

// Track module evaluation even when a failed import is caught by the owner.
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

it("loads French independently and keeps saved names usable on a failed download", async () => {
	const language = { current: "fr" } as const;
	const names = await new ItemNames(language).promise;
	const descriptions = await new ItemDescriptions(language).promise;
	expect(names["Object\t388\tWood"]).toBe("Bois");
	expect(descriptions.get("Object\t388\tWood")).toBe(
		"Description du bois de test.",
	);
	expect(downloads.names).not.toHaveBeenCalled();
	expect(downloads.descriptions).not.toHaveBeenCalled();

	// A missing names table falls back to saved labels. Descriptions have
	// their own error boundary and should report the rejection to it.
	await expect(new ItemNames({ current: "en" }).promise).resolves.toEqual({});
	await expect(
		new ItemDescriptions({ current: "en" }).promise,
	).rejects.toBeInstanceOf(Error);
	expect(downloads.names).toHaveBeenCalledOnce();
	expect(downloads.descriptions).toHaveBeenCalledOnce();
});
