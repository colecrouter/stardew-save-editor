import { expect, it } from "vitest";

import french from "../../src/lib/editor/relationships/translations/fr.json";
import { Villagers } from "../../src/lib/editor/relationships/Villagers.ts";

it("provides a French introduction for each villager under the original game key", () => {
	// Compare both sets so a translated name cannot accidentally replace a key.
	expect(Object.keys(french).sort()).toEqual([...Villagers.keys()].sort());
	for (const [key, description] of Object.entries(french)) {
		expect(description.trim(), key).not.toBe("");
	}
});
