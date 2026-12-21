import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { describe, expect } from "vitest";

import {
	setInventoryItem,
	setInventoryItemProperty,
} from "../../src/lib/editor/inventory/inventory-operations";
import { readChests } from "../../src/lib/editor/inventory/inventory-views";
import type { SaveDocument } from "../../src/lib/editor/session/domain.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history";
import { TransactionDraft } from "../../src/lib/editor/session/transaction-draft";
import { discoverPlacedChests } from "../../src/lib/editor/storage/chest-storage";
import { requireDefined, requireRecord } from "../helpers/assertions.ts";
import {
	documentFixture,
	malformedFixture,
} from "../helpers/fixtures/document.ts";
import { createCatalogItem } from "../helpers/item-catalog.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";

const required = <A>(value: A | undefined): A => {
	if (value === undefined) throw Error("Missing fixture value");
	return value;
};
const nil = null;
const item = (name = "Parsnip") => required(createCatalogItem(name));
function fixture(
	contents: unknown = [item(), { ...item("Sneakers"), opaque: { mod: "007" } }],
) {
	const document = documentFixture();
	document.SaveGame.player.items = [item("Rusty Sword"), nil, nil];
	document.SaveGame.locations = [
		{
			name: "Farm",
			$type: "StardewValley.Farm",
			objects: [
				{
					key: { X: 3, Y: 7 },
					value: {
						$type: "StardewValley.Objects.Chest",
						name: "Chest",
						items: malformedFixture(contents),
						customModData: { owner: "007" },
					},
				},
			],
		},
	];
	return document;
}
function chest(document: SaveDocument) {
	return required(discoverPlacedChests(document)[0]);
}
const ownerId = (document: SaveDocument) => chest(document).id;
const handle = (
	state: { identities: Record<string, string[]> },
	owner: string,
	index: number,
) => required(state.identities[owner]?.[index]);
function move(
	state: { identities: Record<string, string[]> },
	from: string,
	index: number,
	to: string,
	target: number,
) {
	return {
		type: "backpack-move" as const,
		ownerId: from,
		entityId: handle(state, from, index),
		toOwnerId: to,
		toEntityId: handle(state, to, target),
		fromLocation: "backpack" as const,
		toLocation: "backpack" as const,
	};
}

describe("placed chest inventory boundary", () => {
	// The decoded model represents either XML nil spelling as null.
	it.effect(
		"edits a local chest with a null global ID and restores it through Undo/Redo/XML",
		() =>
			Effect.gen(function* () {
				const original = fixture();
				chest(original).container.globalInventoryId = null;
				const id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot;
				expect(
					required(readChests(before, testItemMetadata)[0]).supported,
				).toBe(true);
				expect(before.document).toEqual(original);
				expect(before.entries).toHaveLength(0);
				yield* session.transact(
					setInventoryItem({
						ownerId: id,
						entityId: handle(before, id, 0),
						property: "stack",
						value: 3,
					}),
				);
				const after = yield* session.snapshot;
				expect(chest(after.document).slots[0]).toMatchObject({ stack: 3 });
				expect(chest(after.document).container.globalInventoryId).toEqual(
					chest(original).container.globalInventoryId,
				);
				expect(after.entries).toHaveLength(1);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(original);
				expect(
					parser.parse(exportDocument((yield* session.snapshot).document)),
				).toEqual(parser.parse(exportDocument(original)));
				yield* session.redo;
				expect((yield* session.snapshot).document).toEqual(after.document);
			}),
	);
	it.effect(
		"projects detached slots without initializing empty/singleton save structures",
		() =>
			Effect.gen(function* () {
				for (const shape of [[], undefined, [item()]]) {
					const document = fixture(shape),
						original = structuredClone(document),
						session = yield* makeHistorySession(document),
						state = yield* session.snapshot;
					const projected = required(readChests(state, testItemMetadata)[0]);
					expect(projected.supported).toBe(true);
					expect(projected.slots).toHaveLength(36);
					expect(projected.equipment).toEqual([]);
					expect(projected).not.toHaveProperty("itemContext");
					expect(projected.slots[0]).not.toHaveProperty("raw");
					if (projected.slots[0])
						Object.assign(projected.slots[0], { name: "Changed preview" });
					expect((yield* session.snapshot).document).toEqual(original);
				}
			}),
	);
	it.effect(
		"moves chest records to exact backpack slots and leaves the chest gap and handles in place",
		() =>
			Effect.gen(function* () {
				const original = fixture(),
					id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot;
				const request = move(before, id, 0, "1", 1);
				yield* session.execute([request]);
				const after = yield* session.snapshot;
				expect(after.document.SaveGame.player.items[1]).toEqual(
					chest(original).slots[0],
				);
				expect(chest(after.document).container.items).toEqual([
					null,
					chest(original).slots[1],
				]);
				expect(after.identities["1"]?.[1]).toBe(request.entityId);
				expect(after.identities[id]?.[1]).toBe(before.identities[id]?.[1]);
				expect(after.identities[id]?.[0]).toBe(before.identities["1"]?.[1]);
				expect(chest(after.document).container["customModData"]).toEqual({
					owner: "007",
				});
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(original);
				expect((yield* session.snapshot).identities).toEqual(before.identities);
				yield* session.redo;
				expect((yield* session.snapshot).document).toEqual(after.document);
				expect((yield* session.snapshot).identities).toEqual(after.identities);
			}),
	);
	it.effect(
		"rejects an opaque backpack nil that chest serialization cannot preserve",
		() =>
			Effect.gen(function* () {
				const original = fixture(),
					id = ownerId(original);
				original.SaveGame.player.items[1] = malformedFixture("malformed item");
				const session = yield* makeHistorySession(original),
					before = yield* session.snapshot;
				const result = yield* Effect.result(
					session.execute([move(before, id, 0, "1", 1)]),
				);
				expect(Result.isFailure(result)).toBe(true);
				expect((yield* session.snapshot).document).toEqual(original);
				expect((yield* session.snapshot).identities).toEqual(before.identities);
			}),
	);

	it.effect(
		"swaps whole records across owners, rejects the old owner handle, and preserves byte-identical instances",
		() =>
			Effect.gen(function* () {
				const original = fixture([item(), item()]),
					id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot;
				yield* session.execute([move(before, id, 0, "1", 0)]);
				const after = yield* session.snapshot;
				expect(chest(after.document).slots[0]).toEqual(
					original.SaveGame.player.items[0],
				);
				const stale = yield* Effect.result(
					session.transact(
						setInventoryItem({
							ownerId: id,
							entityId: handle(before, id, 0),
							property: "stack",
							value: 5,
						}),
					),
				);
				expect(Result.isFailure(stale)).toBe(true);
				yield* session.undo;
				yield* session.execute([move(before, id, 0, id, 1)]);
				const identical = yield* session.snapshot;
				expect(identical.document).toEqual(original);
				expect(identical.identities[id]?.[1]).toBe(before.identities[id]?.[0]);
				expect(identical.cursor).toBe(1);
			}),
	);
	it.effect(
		"keeps the chosen virtual slot across XML export, removal, and Undo",
		() =>
			Effect.gen(function* () {
				for (const contents of [[], [item()]]) {
					const original = fixture(contents),
						id = ownerId(original),
						session = yield* makeHistorySession(original),
						before = yield* session.snapshot;
					yield* session.execute([
						{
							type: "backpack-add",
							ownerId: id,
							entityId: handle(before, id, 35),
							catalogId: "Sneakers",
						},
					]);
					const added = yield* session.snapshot,
						newId = `item:${added.nextIdentity}`;
					expect(added.identities[id]?.[35]).toBe(newId);
					const placed = chest(added.document).container.items;
					expect(placed).toEqual([
						...contents,
						...Array<null>(35 - contents.length).fill(null),
						item("Sneakers"),
					]);
					const reopened = parser.parse(exportDocument(added.document));
					// The XML codec may normalize item fields. Compare the saved
					// positions and item IDs separately from the record payload.
					expect(
						chest(reopened).container.items?.map(
							(slot) => slot?.itemId ?? null,
						),
					).toEqual(placed?.map((slot) => slot?.itemId ?? null));
					yield* session.execute([
						{ type: "backpack-remove", ownerId: id, entityId: newId },
					]);
					// An emptied tail need not be serialized. The slot is still
					// available in the projected grid and Undo restores the item.
					expect(
						chest((yield* session.snapshot).document).container.items,
					).toEqual(contents);
					yield* session.undo;
					expect((yield* session.snapshot).document).toEqual(added.document);
					yield* session.undo;
					expect((yield* session.snapshot).document).toEqual(original);
				}
			}),
	);
	it.effect(
		"edits properties field-only without rebuilding singleton wrappers, and blocks raw metadata/eligibility changes",
		() =>
			Effect.gen(function* () {
				const original = fixture([{ ...item("Sneakers"), opaque: "007" }]),
					id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot,
					entityId = handle(before, id, 0);
				yield* session.transact(
					setInventoryItemProperty({
						ownerId: id,
						entityId,
						property: "defenseBonus",
						value: 8,
					}),
				);
				const after = yield* session.snapshot,
					expected = structuredClone(original);
				Object.assign(requireDefined(chest(expected).container.items?.[0]), {
					defenseBonus: 8,
				});
				expect(after.document).toEqual(expected);
				expect(after.identities).toEqual(before.identities);
				const bad = yield* Effect.result(
					session.transact(
						Effect.gen(function* () {
							const draft = yield* TransactionDraft,
								snapshot = yield* draft.read;
							chest(snapshot.state.document).container.specialChestType =
								"BigChest";
							yield* draft.replace(snapshot);
							yield* setInventoryItemProperty({
								ownerId: id,
								entityId,
								property: "defenseBonus",
								value: 9,
							});
						}),
					),
				);
				expect(Result.isFailure(bad)).toBe(true);
				expect((yield* session.snapshot).document).toEqual(after.document);
			}),
	);
	it.effect(
		"allows existing quantity/quality policy in chests and keeps owner-dependent trinkets read-only",
		() =>
			Effect.gen(function* () {
				const original = fixture([item(), item("FairyBox")]),
					id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot;
				yield* session.transact(
					setInventoryItem({
						ownerId: id,
						entityId: handle(before, id, 0),
						property: "stack",
						value: 17,
					}),
				);
				expect(
					requireRecord(chest((yield* session.snapshot).document).slots[0])[
						"stack"
					],
				).toBe(17);
				const bad = yield* Effect.result(
					session.transact(
						setInventoryItemProperty({
							ownerId: id,
							entityId: handle(before, id, 1),
							property: "trinket:level",
							value: 2,
						}),
					),
				);
				expect(Result.isFailure(bad)).toBe(true);
			}),
	);
	it.effect(
		"validates equipment in both directions when transferring directly to or from a chest",
		() =>
			Effect.gen(function* () {
				const original = fixture(),
					id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot,
					boots = required(before.equipmentIdentities["1"]?.boots);
				const invalid = yield* Effect.result(
					session.execute([
						{
							type: "backpack-move",
							ownerId: id,
							entityId: handle(before, id, 0),
							toOwnerId: "1",
							toEntityId: boots,
							toLocation: "boots",
						},
					]),
				);
				expect(Result.isFailure(invalid)).toBe(true);
				yield* session.execute([
					{
						type: "backpack-move",
						ownerId: id,
						entityId: handle(before, id, 1),
						toOwnerId: "1",
						toEntityId: boots,
						toLocation: "boots",
					},
				]);
				const after = yield* session.snapshot;
				expect(after.document.SaveGame.player.boots).toEqual(
					chest(original).slots[1],
				);
				expect(after.equipmentIdentities["1"]?.boots).toBe(
					before.identities[id]?.[1],
				);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(original);
			}),
	);
	it.effect(
		"shares one slot array for same-chest low-level equipment exchanges",
		() =>
			Effect.gen(function* () {
				const original = fixture(),
					id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot;
				yield* session.execute([
					{
						type: "equipment-swap",
						ownerId: id,
						slot: 0,
						toOwnerId: id,
						toSlot: 1,
					},
				]);
				const after = yield* session.snapshot;
				expect(chest(after.document).slots.slice(0, 2)).toEqual(
					chest(original).slots.slice(0, 2).reverse(),
				);
				expect(after.identities[id]?.slice(0, 2)).toEqual(
					before.identities[id]?.slice(0, 2).reverse(),
				);
			}),
	);

	it.effect("leaves imported nil gaps and Redo untouched on a self-drop", () =>
		Effect.gen(function* () {
			const original = fixture([nil, item(), nil]),
				id = ownerId(original),
				session = yield* makeHistorySession(original),
				before = yield* session.snapshot;
			yield* session.execute([move(before, id, 1, "1", 1)]);
			yield* session.undo;
			yield* session.execute([move(before, id, 1, id, 1)]);
			const after = yield* session.snapshot;
			expect(after.document).toEqual(original);
			expect(after.identities).toEqual(before.identities);
			expect(after.cursor).toBe(0);
			yield* session.redo;
			expect((yield* session.snapshot).cursor).toBe(1);
		}),
	);
	it.effect(
		"preserves imported overflow records and restores their extra identity on Undo",
		() =>
			Effect.gen(function* () {
				const original = fixture(
						Array.from({ length: 71 }, (_, index) => ({
							...item(),
							opaque: index,
						})),
					),
					id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot;
				expect(
					required(readChests(before, testItemMetadata)[0]).slots,
				).toHaveLength(71);
				yield* session.execute([
					{
						type: "backpack-remove",
						ownerId: id,
						entityId: handle(before, id, 70),
					},
				]);
				const after = yield* session.snapshot;
				expect(
					required(readChests(after, testItemMetadata)[0]).slots,
				).toHaveLength(70);
				expect(chest(after.document).slots.slice(0, 70)).toEqual(
					chest(original).slots.slice(0, 70),
				);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(original);
				expect((yield* session.snapshot).identities).toEqual(before.identities);
			}),
	);
	it.effect(
		"rejects unsupported shared storage and raw writes made after an approved property",
		() =>
			Effect.gen(function* () {
				const malformed = fixture();
				chest(malformed).container.specialChestType = "JunimoChest";
				const closed = yield* makeHistorySession(malformed);
				expect(
					required(readChests(yield* closed.snapshot, testItemMetadata)[0])
						.supported,
				).toBe(false);
				const original = fixture(),
					id = ownerId(original),
					session = yield* makeHistorySession(original),
					before = yield* session.snapshot;
				const result = yield* Effect.result(
					session.transact(
						Effect.gen(function* () {
							yield* setInventoryItem({
								ownerId: id,
								entityId: handle(before, id, 0),
								property: "stack",
								value: 9,
							});
							const draft = yield* TransactionDraft,
								snapshot = yield* draft.read;
							chest(snapshot.state.document).container["customModData"] = {
								forged: true,
							};
							yield* draft.replace(snapshot);
						}),
					),
				);
				expect(Result.isFailure(result)).toBe(true);
				expect((yield* session.snapshot).document).toEqual(original);
				expect((yield* session.snapshot).cursor).toBe(0);
			}),
	);

	it.effect(
		"rejects shared storage and owner ID collisions without affecting other save operations",
		() =>
			Effect.gen(function* () {
				const document = fixture();
				document.SaveGame.player.UniqueMultiplayerID = malformedFixture(
					ownerId(document),
				);
				const session = yield* makeHistorySession(document),
					state = yield* session.snapshot;
				expect(required(readChests(state, testItemMetadata)[0]).supported).toBe(
					false,
				);
				const result = yield* Effect.result(
					session.execute([
						{
							type: "backpack-add",
							ownerId: ownerId(document),
							entityId: handle(state, ownerId(document), 1),
							catalogId: "Parsnip",
						},
					]),
				);
				expect(Result.isFailure(result)).toBe(true);
				yield* session.execute([{ type: "farm-name", value: "Still works" }]);
				expect(
					(yield* session.snapshot).document.SaveGame.player.farmName,
				).toBe("Still works");
			}),
	);
});
