import { Result } from "effect";
import { get } from "svelte/store";
import { describe, expect, it } from "vitest";

import {
	readFarmSettings,
	setFarmSettings,
} from "../../../src/lib/editor/farm/farm-operations";
import { editorFixture } from "../../helpers/fixtures/document.ts";
import { exportDocument } from "../helpers/codec.ts";
import { fullSaveFixture } from "../helpers/full-save.ts";
import { importTestSave as openEditor } from "../helpers/import-save.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

// These integration scenarios repeatedly parse or export the 6.6 MB save fixture.
// These full-save assertions verify preservation and workflow, not latency.
// The shared runner deadline covers codec work under normal test concurrency.
describe("full-save farm operations", () => {
	it("farm settings update multiplayer copies atomically and preserve opaque records through undo/export", async () => {
		const document = fullSaveFixture();
		const game = document.SaveGame;
		// Include an unclaimed cabin record: shared farm copies belong to serialized
		// farmers even when the legacy presentation does not list that farmer by name.
		const guest = {
			...structuredClone(game.player),
			name: "",
			UniqueMultiplayerID: 123456789n,
		};
		Object.assign(game.player, { customModData: { opaque: "007" } });
		Object.assign(guest, { customModData: { opaque: ["2", "0007"] } });
		game.farmhands = [guest];
		const opened = await openEditor(bytes(exportDocument(document)));
		try {
			const before = await opened.model.snapshot();
			const result = await opened.model.commands.transact(
				setFarmSettings({
					name: "New Farm",
					profitPercent: 75,
					monsters: true,
					mineRewards: "Remixed",
				}),
			);
			expect(result && Result.isSuccess(result)).toBe(true);
			const after = await opened.model.snapshot();
			const edited = after.document.SaveGame;
			expect(edited.player.farmName).toBe("New Farm");
			expect(edited.player.difficultyModifier).toBe(0.75);
			expect.assert(
				edited.farmhands.length > 0,
				"Expected the edited farmhand copy",
			);
			expect(edited.farmhands[0]?.farmName).toBe("New Farm");
			expect(edited.farmhands[0]?.difficultyModifier).toBe(0.75);
			expect(edited.shouldSpawnMonsters).toBe(true);
			expect(edited.shuffleMineChests).toBe("Remixed");
			expect(after.domainState).toEqual(before.domainState);
			expect(after.entries).toHaveLength(1);
			expect(after.entries[0]?.annotations[0]?.tags).toContain("farm");
			const expected = structuredClone(before.document);
			const expectedGame = expected.SaveGame;
			expectedGame.player.farmName = "New Farm";
			expectedGame.player.difficultyModifier = 0.75;
			if (!Array.isArray(expectedGame.farmhands))
				throw Error("Expected the fixture farmhand container");
			const expectedGuest = expectedGame.farmhands[0];
			if (!expectedGuest) throw Error("Expected the fixture farmhand copy");
			expectedGuest.farmName = "New Farm";
			expectedGuest.difficultyModifier = 0.75;
			expectedGame.shouldSpawnMonsters = true;
			expectedGame.shuffleMineChests = "Remixed";
			expect(after.document).toEqual(expected);
			await opened.model.commands.undo();
			expect((await opened.model.snapshot()).document).toEqual(before.document);
			await opened.model.commands.redo();
			expect((await opened.model.snapshot()).document).toEqual(expected);
			const output = await opened.model.commands.export();
			expect(output && Result.isSuccess(output)).toBe(true);
			if (!output || Result.isFailure(output))
				throw Error("Expected a valid exported farm save");
			const reloaded = await openEditor(output.success);
			try {
				expect(get(reloaded.model.view)?.farm).toMatchObject({
					name: "New Farm",
					profitPercent: 75,
					monsters: true,
					mineRewards: "Remixed",
				});
				expect(get(reloaded.model.view)?.net).toEqual([]);
			} finally {
				await reloaded.close();
			}
		} finally {
			await opened.close();
		}
	});
});

it("an imported out-of-range multiplier survives edits to other fields", async () => {
	const document = editorFixture();
	const game = document.SaveGame;
	// Request validation governs deliberate edits, not normalization of an
	// imported modded baseline that the user has not chosen to replace.
	game.player.difficultyModifier = 12.345;
	const opened = await openEditor(bytes(exportDocument(document)));
	try {
		const before = await opened.model.snapshot();
		const result = await opened.model.commands.transact(
			setFarmSettings({
				monsters: !readFarmSettings(before.document).monsters,
			}),
		);
		expect(result && Result.isSuccess(result)).toBe(true);
		const after = await opened.model.snapshot();
		expect(after.document.SaveGame.player.difficultyModifier).toBe(
			Math.fround(12.345),
		);
		const expected = structuredClone(before.document);
		expected.SaveGame.shouldSpawnMonsters = !readFarmSettings(before.document)
			.monsters;
		expect(after.document).toEqual(expected);
	} finally {
		await opened.close();
	}
});

// Reuse this suite’s decoded public baseline to verify that fixture consumers
// receive independent nested records with the original saved representations.
it("keeps nested fixture edits private and preserves bigint identities", () => {
	const first = fullSaveFixture();
	const expected = structuredClone(first.SaveGame.player);
	first.SaveGame.player.money = -1;
	first.SaveGame.player.items.length = 0;

	// A later consumer must see the pristine run baseline, not the first test's edits.
	const second = fullSaveFixture();
	expect(second.SaveGame.player).toEqual(expected);
	expect(typeof second.SaveGame.player.UniqueMultiplayerID).toBe("bigint");
});
