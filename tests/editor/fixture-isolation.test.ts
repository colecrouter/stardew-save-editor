import { expect, it } from "vitest";

import { parser } from "../integration/helpers/codec.ts";
import { fullSaveXml } from "../integration/helpers/full-save.ts";

it("keeps nested edits private while preserving bigint fixture identities", () => {
	const first = parser.parse(fullSaveXml);
	const expected = structuredClone(first.SaveGame.player);
	first.SaveGame.player.money = -1;
	first.SaveGame.player.items.length = 0;

	// A later consumer must see the pristine run baseline, not the first test's edits.
	const second = parser.parse(fullSaveXml);
	expect(second.SaveGame.player).toEqual(expected);
	expect(typeof second.SaveGame.player.UniqueMultiplayerID).toBe("bigint");
});
