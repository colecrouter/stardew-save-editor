import { Effect, Result } from "effect";
import { get } from "svelte/store";
import { describe, expect, it } from "vitest";

import { setCalendarDate } from "../../src/lib/editor/calendar/calendar-operations";
import {
	readFarmSettings,
	setFarmSettings,
} from "../../src/lib/editor/farm/farm-operations";
import { requireRecord } from "../helpers/assertions.ts";
import {
	documentFixture,
	editorFixture,
	malformedFixture,
} from "../helpers/fixtures/document.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";

// Known-field decoding rejects malformed layout values on import. The defensive
// read model must still distinguish opaque values from named modded maps without
// rewriting either representation when used against an existing document.
it.each([
	{ value: "0", label: "Standard" },
	{ value: "1", label: "Riverland" },
	{ value: "2", label: "Forest" },
	{ value: "3", label: "Hill-top" },
	{ value: "4", label: "Wilderness" },
	{ value: "5", label: "Four Corners" },
	{ value: "6", label: "Beach" },
	{ value: "ModdedMap", label: "Custom (ModdedMap)" },
	{ value: "MeadowlandsFarm", label: "Meadowlands" },
	{ value: undefined, label: "Custom (not recorded)" },
	{ value: null, label: "Custom (not recorded)" },
	{ value: { map: "ModdedMap" }, label: "Custom (unsupported saved value)" },
	{ value: ["ModdedMap"], label: "Custom (unsupported saved value)" },
	{ value: false, label: "Custom (unsupported saved value)" },
	// The editor's decoded contract requires strings, even for numeric-looking IDs.
	// A legacy numeric representation is malformed here and is not silently normalized.
	{ value: 3, label: "Custom (unsupported saved value)" },
])(
	"projects layout $value as $label without mutating it",
	({ value, label }) => {
		const document = documentFixture();
		Object.assign(document.SaveGame, { whichFarm: value });
		const baseline = structuredClone(document);
		expect(
			readFarmSettings(document).creation.find(
				(setting) => setting.label === "Farm type",
			)?.value,
		).toBe(label);
		expect(document).toEqual(baseline);
	},
);

describe("farm settings", () => {
	it("a failed grouped farm edit leaves the document, calendar state and redo branch unchanged", async () => {
		const opened = await openTestEditor(calendarFarmFixture());
		try {
			await opened.model.commands.transact(
				setFarmSettings({ name: "Redo Farm" }),
			);
			await opened.model.commands.undo();
			const before = await opened.model.snapshot();
			const result = await opened.model.commands.transact(
				Effect.gen(function* () {
					yield* setCalendarDate({ day: 9 });
					yield* setFarmSettings({
						name: "Must not publish",
						profitPercent: 0,
					});
				}),
			);
			expect(result && Result.isFailure(result) && result.failure._tag).toBe(
				"FarmSettingsInvalid",
			);
			expect(await opened.model.snapshot()).toEqual(before);
			await opened.model.commands.redo();
			expect(get(opened.model.view)?.farm.name).toBe("Redo Farm");
		} finally {
			await opened.close();
		}
	});

	it("display defaults and custom mine modes do not become writes when another farm field changes", async () => {
		const document = editorFixture();
		const game = requireRecord(document.SaveGame);
		const player = requireRecord(game["player"]);
		delete player["difficultyModifier"];
		delete game["shouldSpawnMonsters"];
		game["shuffleMineChests"] = "ModdedRewardMode";
		game["whichFarm"] = "ModdedMap";
		// These deliberately unsupported known-field values cannot pass XML decoding.
		// Exercise the defensive projection directly, retaining export coverage above.
		const initial = readFarmSettings(document);
		expect(initial.profitPercent).toBe(100);
		expect(initial.monsters).toBe(false);
		expect(initial.mineRewards).toBe("ModdedRewardMode");
		const opened = await openTestEditor(document);
		try {
			await opened.model.commands.transact(
				setFarmSettings({ name: "Only Name" }),
			);
			const after = (await opened.model.snapshot()).document;
			expect(Object.hasOwn(after.SaveGame.player, "difficultyModifier")).toBe(
				false,
			);
			expect(Object.hasOwn(after.SaveGame, "shouldSpawnMonsters")).toBe(false);
			expect(requireRecord(after.SaveGame)["shuffleMineChests"]).toBe(
				"ModdedRewardMode",
			);
			expect(readFarmSettings(after).creation).toEqual(initial.creation);
		} finally {
			await opened.close();
		}
	});

	it("farm no-ops retain no action and an explicit stale revision cannot overwrite newer calendar edits", async () => {
		const opened = await openTestEditor(calendarFarmFixture());
		try {
			const initial = await opened.model.snapshot();
			await opened.model.commands.transact(setFarmSettings({}));
			const source = get(opened.model.view);
			if (!source) throw Error("Expected a committed farm projection");
			await opened.model.commands.transact(
				setFarmSettings({ name: source.farm.name }),
			);
			expect(await opened.model.snapshot()).toEqual(initial);
			await opened.model.commands.transact(setCalendarDate({ day: 8 }));
			const beforeStale = await opened.model.snapshot();
			const result = await opened.model.commands.transact(
				setFarmSettings({ name: "Stale Name" }),
				source.revision,
			);
			expect(
				result && Result.isFailure(result) && result.failure,
			).toMatchObject({
				_tag: "MutationError",
			});
			expect(await opened.model.snapshot()).toEqual(beforeStale);
		} finally {
			await opened.close();
		}
	});

	it("inherited monster settings do not become edits alongside an own farm name", async () => {
		const document = editorFixture();
		// Force a baseline opposite the prototype value so a leaked inherited edit
		// cannot pass simply because the fixture already had monsters enabled.
		document.SaveGame.shouldSpawnMonsters = false;
		// Isolate the prototype check from the separate multiplayer-copy guarantee.
		document.SaveGame.farmhands = [];
		const opened = await openTestEditor(document);
		try {
			const before = await opened.model.snapshot();
			const request: unknown = Object.assign(
				Object.create({ monsters: true, profitPercent: 0 }),
				{ name: "Own" },
			);
			const result = await opened.model.commands.transact(
				setFarmSettings(
					malformedFixture<Parameters<typeof setFarmSettings>[0]>(request),
				),
			);
			expect(result && Result.isSuccess(result)).toBe(true);
			const after = await opened.model.snapshot();
			const expected = structuredClone(before.document);
			expected.SaveGame.player.farmName = "Own";
			expect(after.document).toEqual(expected);
			expect(after.document.SaveGame.shouldSpawnMonsters).toBe(false);
			expect(after.entries).toHaveLength(1);
		} finally {
			await opened.close();
		}
	});

	it.each([
		{ name: "   " },
		{ profitPercent: 0 },
		{ profitPercent: 1001 },
		{ profitPercent: Number.NaN },
		{ mineRewards: "Unsupported" },
		{ monsters: malformedFixture<never>("yes") },
		// Runtime callers may bypass TypeScript; validation must reject the entire
		// request before a valid sibling field can produce any staged writes.
		malformedFixture<never>({
			name: "Must not publish",
			profitPercent: undefined,
		}),
		malformedFixture<never>({
			name: "Must not publish",
			unsupportedSetting: true,
		}),
		malformedFixture<never>(
			Object.assign(Object.create({ profitPercent: 75 }), {
				name: "Must not publish",
				profitPercent: 0,
			}),
		),
	])(
		"invalid farm request %j preserves all committed state",
		async (change) => {
			const opened = await openTestEditor(editorFixture());
			try {
				const before = await opened.model.snapshot();
				const result = await opened.model.commands.transact(
					setFarmSettings(change),
				);
				expect(result && Result.isFailure(result) && result.failure._tag).toBe(
					"FarmSettingsInvalid",
				);
				expect(await opened.model.snapshot()).toEqual(before);
			} finally {
				await opened.close();
			}
		},
	);
});
