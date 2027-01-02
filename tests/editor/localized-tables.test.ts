import { expect, it, vi } from "vitest";

import { BundleNames } from "$lib/editor/community/bundle-names.svelte.ts";
import { LocationNames } from "$lib/editor/locations/location-names.svelte.ts";
import { AchievementText } from "$lib/editor/progress/achievement-text.svelte.ts";

vi.mock("$catalogs/location-names-fr.json", () => {
	throw new Error("offline");
});

it("keeps an unavailable location catalog separate from English", async () => {
	await expect(
		new LocationNames({ current: "fr" }).promise,
	).rejects.toBeInstanceOf(Error);
	expect(await new LocationNames({ current: "en" }).promise).toHaveProperty(
		"Beach",
		"Pelican Beach",
	);
});

it("loads French overlays and leaves English source fields alone", async () => {
	const french = new BundleNames({ current: "fr" });
	const pending = french.promise;
	expect(await new BundleNames({ current: "en" }).promise).toEqual({});
	expect(await pending).toHaveProperty(
		"Spring Foraging",
		"Cueillette de printemps",
	);
	expect(await new AchievementText({ current: "fr" }).promise).toHaveProperty(
		"0.name",
		"Débutant",
	);
});
