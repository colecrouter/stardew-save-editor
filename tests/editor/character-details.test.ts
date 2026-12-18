import { it } from "@effect/vitest";
import { Effect } from "effect";
import { describe, expect } from "vitest";

import {
	readCharacterDetails,
	setCharacterDetails,
} from "../../src/lib/editor/character/character-details.ts";
import { setInventoryItem } from "../../src/lib/editor/inventory/inventory-operations.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history.ts";
import { TransactionDraft } from "../../src/lib/editor/session/transaction-draft.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";

function fixture() {
	const document = documentFixture();
	Object.assign(document.SaveGame.player, {
		totalMoneyEarned: 1125,
		maxHealth: 140,
		health: 90,
		maxStamina: 270,
		stamina: 100,
		qiGems: 4,
		clubCoins: 5,
		houseUpgradeLevel: 1,
		daysUntilHouseUpgrade: 2,
		trashCanLevel: 0,
		toolBeingUpgraded: {
			$type: "StardewValley.Tools.GenericTool",
			itemId: "CopperTrashCan",
		},
		daysLeftForToolUpgrade: 1,
		mailReceived: ["mod.flag", "HasTownKey", "HasTownKey"],
		testMetadatamailReceived: { opaque: "keep" },
	});
	return document;
}

describe("character detail edits", () => {
	// Exercise both saved integer representations through the same transaction
	// path used by the controls, including preservation and export/reimport.
	it.effect.each([
		{ key: "money", raw: "money", label: "Current funds", max: 2147483647 },
		{
			key: "earnings",
			raw: "totalMoneyEarned",
			label: "Lifetime earnings",
			max: 4294967295,
		},
	] as const)(
		"restores $label with validation, export and Undo/Redo",
		({ key, raw, label, max }) =>
			Effect.gen(function* () {
				const document = fixture();
				const baseline = structuredClone(document);
				expect(
					readCharacterDetails(document, "1").numbers.find(
						(entry) => entry.key === key,
					),
				).toMatchObject({ label, available: true, min: 0, max });
				const session = yield* makeHistorySession(document);
				// Rejected edits must leave the complete save and history untouched.
				for (const value of [-1, 0.5, max + 1]) {
					const result = yield* Effect.result(
						session.transact(
							setCharacterDetails({ farmerId: "1", key, value }),
						),
					);
					expect(result._tag).toBe("Failure");
				}
				expect((yield* session.snapshot).document).toEqual(baseline);
				expect((yield* session.snapshot).entries).toHaveLength(0);
				for (const value of [0, max]) {
					yield* session.transact(
						setCharacterDetails({ farmerId: "1", key, value }),
					);
					const expected = structuredClone(baseline);
					Object.assign(expected.SaveGame.player, { [raw]: value });
					const edited = (yield* session.snapshot).document;
					expect(edited).toEqual(expected);
					expect(
						parser.parse(exportDocument(edited)).SaveGame.player[raw],
					).toBe(value);
					yield* session.undo;
					expect((yield* session.snapshot).document).toEqual(baseline);
					yield* session.redo;
					expect((yield* session.snapshot).document).toEqual(expected);
					yield* session.undo;
				}
			}),
	);

	it("projects without mutation and keeps Clint's trash can locked", () => {
		const document = fixture(),
			baseline = structuredClone(document);
		const view = readCharacterDetails(document, "1");
		expect(view.numbers.find((entry) => entry.key === "trash")?.available).toBe(
			false,
		);
		expect(view.numbers.find((entry) => entry.key === "house-days")?.min).toBe(
			1,
		);
		expect(document).toEqual(baseline);
	});
	it.effect(
		"edits max stats without changing current stats, and undo restores exactly",
		() =>
			Effect.gen(function* () {
				const document = fixture(),
					baseline = structuredClone(document);
				const session = yield* makeHistorySession(document);
				yield* session.transact(
					setCharacterDetails({ farmerId: "1", key: "health", value: 200 }),
				);
				expect(
					(yield* session.snapshot).document.SaveGame.player,
				).toMatchObject({ maxHealth: 200, health: 90 });
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(baseline);
			}),
	);
	it.effect("removes only owned mail flags and preserves opaque members", () =>
		Effect.gen(function* () {
			const session = yield* makeHistorySession(fixture());
			yield* session.transact(
				setCharacterDetails({
					farmerId: "1",
					key: "HasTownKey",
					value: false,
				}),
			);
			expect((yield* session.snapshot).document.SaveGame.player).toMatchObject({
				mailReceived: ["mod.flag"],
				testMetadatamailReceived: { opaque: "keep" },
			});
		}),
	);
	it.effect(
		"rejects zero during active construction and cancels with the game sentinel",
		() =>
			Effect.gen(function* () {
				const session = yield* makeHistorySession(fixture());
				const failure = yield* Effect.result(
					session.transact(
						setCharacterDetails({
							farmerId: "1",
							key: "house-days",
							value: 0,
						}),
					),
				);
				expect(failure._tag).toBe("Failure");
				yield* session.transact(
					setCharacterDetails({
						farmerId: "1",
						key: "house-cancel",
						value: true,
					}),
				);
				expect(
					(yield* session.snapshot).document.SaveGame.player,
				).toMatchObject({ daysUntilHouseUpgrade: -1 });
			}),
	);
});

it.effect(
	"resizes canonical backpacks with exact Undo/Redo identities and stale handle rejection",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame.player, {
				maxItems: 12,
				items: Array.from({ length: 12 }, () => null),
			});
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			yield* session.transact(
				setCharacterDetails({ farmerId: "1", key: "backpack", value: "24" }),
			);
			const expanded = yield* session.snapshot;
			expect(expanded.document.SaveGame.player.items).toHaveLength(24);
			expect(expanded.identities["1"]?.slice(0, 12)).toEqual(
				before.identities["1"],
			);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
			expect((yield* session.snapshot).identities).toEqual(before.identities);
			yield* session.redo;
			expect((yield* session.snapshot).identities).toEqual(expanded.identities);
			yield* session.transact(
				setCharacterDetails({ farmerId: "1", key: "backpack", value: "12" }),
			);
			expect(
				(yield* session.snapshot).document.SaveGame.player.items,
			).toHaveLength(12);
			yield* session.transact(
				setCharacterDetails({ farmerId: "1", key: "backpack", value: "24" }),
			);
			expect((yield* session.snapshot).identities["1"]?.[23]).not.toEqual(
				expanded.identities["1"]?.[23],
			);
		}),
);
it.effect("never shrinks away an opaque nil marker or item", () =>
	Effect.gen(function* () {
		const document = fixture();
		Object.assign(document.SaveGame.player, {
			maxItems: 24,
			items: Array.from({ length: 24 }, (_, index) =>
				index === 23 ? { "@_xsi:nil": "true", customModData: "keep" } : null,
			),
		});
		const session = yield* makeHistorySession(document);
		const before = yield* session.snapshot;
		const result = yield* Effect.result(
			session.transact(
				setCharacterDetails({
					farmerId: "1",
					key: "backpack",
					value: "12",
				}),
			),
		);
		expect(result._tag).toBe("Failure");
		expect((yield* session.snapshot).document).toEqual(before.document);
	}),
);

it.effect("rejects a removed slot handle after shrink and regrowth", () =>
	Effect.gen(function* () {
		const document = fixture();
		Object.assign(document.SaveGame.player, {
			maxItems: 24,
			items: Array.from({ length: 24 }, () => null),
		});
		const session = yield* makeHistorySession(document);
		const stale = (yield* session.snapshot).identities["1"]?.[23];
		if (stale == null || stale.length === 0)
			throw new Error("Missing test handle");
		yield* session.transact(
			setCharacterDetails({ farmerId: "1", key: "backpack", value: "12" }),
		);
		yield* session.transact(
			setCharacterDetails({ farmerId: "1", key: "backpack", value: "24" }),
		);
		const before = yield* session.snapshot;
		const failure = yield* Effect.result(
			session.transact(
				setInventoryItem({
					ownerId: "1",
					entityId: stale,
					property: "stack",
					value: 2,
				}),
			),
		);
		expect(failure._tag).toBe("Failure");
		expect((yield* session.snapshot).document).toEqual(before.document);
	}),
);

it.effect(
	"net-zero capacity transactions publish no identities or history",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame.player, {
				maxItems: 24,
				items: Array.from({ length: 24 }, () => null),
			});
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			for (const intermediate of [12, 36]) {
				yield* session.transact(
					Effect.gen(function* () {
						yield* setCharacterDetails({
							farmerId: "1",
							key: "backpack",
							value: String(intermediate),
						});
						yield* setCharacterDetails({
							farmerId: "1",
							key: "backpack",
							value: "24",
						});
					}),
				);
				const after = yield* session.snapshot;
				expect(after.document).toEqual(before.document);
				expect(after.identities).toEqual(before.identities);
				expect(after.entries).toHaveLength(0);
			}
		}),
);

it.effect(
	"composes retained item edits before shrinking without losing item identity",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame.player, {
				maxItems: 24,
				items: Array.from({ length: 24 }, () => null),
			});
			document.SaveGame.player.items[0] = {
				$type: "StardewValley.Object",
				itemId: "24",
				name: "Parsnip",
				bigCraftable: false,
				category: -75,
				stack: 3,
				quality: 0,
			};
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const entityId = before.identities["1"]?.[0];
			if (entityId == null || entityId.length === 0)
				throw new Error("Missing retained identity");
			yield* session.transact(
				Effect.gen(function* () {
					yield* setInventoryItem({
						ownerId: "1",
						entityId,
						property: "stack",
						value: 9,
					});
					yield* setCharacterDetails({
						farmerId: "1",
						key: "backpack",
						value: "12",
					});
				}),
			);
			const after = yield* session.snapshot;
			expect(after.document.SaveGame.player.items[0]).toMatchObject({
				stack: 9,
			});
			expect(after.identities["1"]?.[0]).toBe(entityId);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
		}),
);

it.effect(
	"rejects raw capacity tampering after an otherwise authorized resize",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame.player, {
				maxItems: 12,
				items: Array.from({ length: 12 }, () => null),
			});
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const failure = yield* Effect.result(
				session.transact(
					Effect.gen(function* () {
						yield* setCharacterDetails({
							farmerId: "1",
							key: "backpack",
							value: "24",
						});
						const draft = yield* TransactionDraft;
						const snapshot = yield* draft.read;
						Object.assign(snapshot.state.document.SaveGame.player, {
							maxItems: 36,
						});
						yield* draft.replace(snapshot);
					}),
				),
			);
			expect(failure._tag).toBe("Failure");
			expect((yield* session.snapshot).document).toEqual(before.document);
			expect((yield* session.snapshot).identities).toEqual(before.identities);
		}),
);
