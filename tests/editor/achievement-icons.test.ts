import { expect, it } from "vitest";

import sources from "../../static/assets/achievements/sources.json";
import { catalog } from "../helpers/progress-diagnostics.ts";

it("maps both Steam artwork variants to their saved achievement IDs", () => {
	const mapping = new Map(Object.entries(sources.achievements));
	// Cross-check the synthetic catalog's IDs and names. Independently verify
	// every maintained artwork pair so the small fixture cannot hide omissions.
	for (const award of catalog.achievements) {
		const entry = mapping.get(String(award.id));
		if (!entry) throw new Error(`Missing Steam artwork for ${award.name}`);
		expect(entry.name).toBe(award.name);
	}
	for (const [id, entry] of mapping) {
		// Greenhorn has a prefixed Steam API key; filenames consistently retain
		// the game's saved ID so artwork cannot shift with Steam's display order.
		expect(entry.steamApiName).toBe(id === "0" ? "a0" : id);
		for (const [state, suffix] of [
			["unlocked", ""],
			["locked", "-locked"],
		] as const) {
			const image = entry[state];
			expect(image.file).toBe(`${id}${suffix}.jpg`);
			expect(new URL(image.url).hostname).toBe("shared.fastly.steamstatic.com");
			// The deployment check compares these recorded hashes with the real JPEGs.
			expect(image.sha256).toMatch(/^[a-f0-9]{64}$/);
		}
	}
});
