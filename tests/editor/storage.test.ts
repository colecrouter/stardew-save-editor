import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { describe, expect } from "vitest";

import { readChests } from "../../src/lib/editor/inventory/inventory-views";
import type { Item } from "../../src/lib/editor/session/domain.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history";
import { discoverPlacedChests } from "../../src/lib/editor/storage/chest-storage";
import { searchStorage } from "../../src/lib/editor/storage/storage-domain";
import { setStorageQuality } from "../../src/lib/editor/storage/storage-operations";
import {
	documentFixture,
	malformedFixture,
} from "../helpers/fixtures/document.ts";
import { createCatalogItem } from "../helpers/item-catalog.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";

const required = <T>(value: T | undefined): T => {
	if (value === undefined) throw new Error("Missing fixture value");
	return value;
};
const item = (name: string) => required(createCatalogItem(name));
function fixture(
	contents: unknown[][] = [[item("Parsnip"), item("Wood")], [item("Parsnip")]],
) {
	const document = documentFixture();
	const chests = contents.map((items) => ({
		$type: "StardewValley.Objects.Chest" as const,
		playerChest: true,
		itemId: "130",
		name: "Chest",
		items: malformedFixture<(Item | null)[]>(items),
		specialChestType: "None",
		customModData: { opaque: "007" },
	}));
	document.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			objects: chests.map((chest, index) => ({
				key: { X: index + 3, Y: 7 },
				value: chest,
			})),
		},
	];
	return { document, chests };
}
const handle = (
	state: { identities: Record<string, string[]> },
	ownerId: string,
	index: number,
) => required(state.identities[ownerId]?.[index]);

describe("storage command boundary", () => {
	it.effect(
		"organizes tools first and leaves complete stacks and empty markers as paired lifetimes",
		() =>
			Effect.gen(function* () {
				const { document } = fixture();
				document.SaveGame.player.items = [
					item("Wood"),
					null,
					item("Parsnip"),
					item("Rusty Sword"),
					{ ...item("Parsnip"), stack: 7 },
				];
				const session = yield* makeHistorySession(document),
					before = yield* session.snapshot;
				yield* session.execute([{ type: "inventory-organize", ownerId: "1" }]);
				const after = yield* session.snapshot,
					slots = after.document.SaveGame.player.items;
				expect(slots[0]).toMatchObject({ name: "Rusty Sword" });
				expect(
					slots.filter(
						(value) =>
							typeof value === "object" &&
							value !== null &&
							"name" in value &&
							value.name === "Parsnip",
					),
				).toHaveLength(2);
				expect(slots.at(-1)).toBeNull();
				expect(after.identities["1"]?.at(-1)).toBe(before.identities["1"]?.[1]);
				for (const [index, value] of slots.entries())
					expect(value).toEqual(
						before.document.SaveGame.player.items[
							required(
								before.identities["1"]?.indexOf(handle(after, "1", index)),
							)
						],
					);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(before.document);
				yield* session.redo;
				expect((yield* session.snapshot).identities).toEqual(after.identities);
			}),
	);
	it.effect(
		"packs chest gaps on Organize and preserves each item handle and raw member",
		() =>
			Effect.gen(function* () {
				const { document } = fixture([
						[item("Wood"), null, item("Parsnip"), item("Rusty Sword")],
					]),
					session = yield* makeHistorySession(document),
					before = yield* session.snapshot;
				const chest = required(discoverPlacedChests(before.document)[0]);
				yield* session.execute([
					{ type: "inventory-organize", ownerId: chest.id },
				]);
				const after = yield* session.snapshot,
					result = required(discoverPlacedChests(after.document)[0]);
				expect(result.container["customModData"]).toEqual({ opaque: "007" });
				expect(result.slots[0]).toMatchObject({ name: "Rusty Sword" });
				// Organize is the explicit action that closes gaps and sorts.
				expect(result.serializedLength).toBe(3);
				expect(handle(after, chest.id, 0)).toBe(handle(before, chest.id, 3));
				expect(after.identities[chest.id]).toHaveLength(36);
			}),
	);
	it.effect(
		"transfers a captured set atomically and trims an emptied source",
		() =>
			Effect.gen(function* () {
				const { document } = fixture(),
					session = yield* makeHistorySession(document),
					before = yield* session.snapshot;
				const [source, target] = discoverPlacedChests(before.document);
				const from = required(source),
					to = required(target);
				const ids = [handle(before, from.id, 0), handle(before, from.id, 1)];
				yield* session.execute([
					{
						type: "inventory-transfer",
						ownerId: to.id,
						sources: ids.map((entityId) => ({ ownerId: from.id, entityId })),
					},
				]);
				const after = yield* session.snapshot;
				expect(
					required(discoverPlacedChests(after.document)[0]).serializedLength,
				).toBe(0);
				// Vitest types asymmetric matchers as any. Keep expected matcher values
				// unknown so they cannot weaken the surrounding saved-data assertions.
				expect(after.identities[to.id]).toEqual(
					expect.arrayContaining(ids) as unknown,
				);
				expect(after.entries).toHaveLength(1);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(before.document);
				yield* session.redo;
				expect((yield* session.snapshot).identities).toEqual(after.identities);
			}),
	);
	it.effect(
		"rejects a stale source or insufficient room without touching either endpoint",
		() =>
			Effect.gen(function* () {
				const { document } = fixture([
					[item("Wood"), item("Parsnip")],
					Array.from({ length: 35 }, () => item("Wood")),
				]);
				const session = yield* makeHistorySession(document),
					before = yield* session.snapshot;
				const [source, target] = discoverPlacedChests(before.document),
					from = required(source),
					to = required(target);
				const sources = [0, 1].map((index) => ({
					ownerId: from.id,
					entityId: handle(before, from.id, index),
				}));
				// Retain the counts for display without parsing a diagnostic string.
				const rejection = yield* Effect.flip(
					session.execute([
						{ type: "inventory-transfer", ownerId: to.id, sources },
					]),
				);
				expect(rejection).toMatchObject({
					problem: { kind: "transferSpace", needed: 2, free: 1 },
				});
				expect(
					Result.isFailure(
						yield* Effect.result(
							session.execute([
								{
									type: "inventory-transfer",
									ownerId: to.id,
									sources: [{ ownerId: from.id, entityId: "stale" }],
								},
							]),
						),
					),
				).toBe(true);
				expect(yield* session.snapshot).toEqual(before);
			}),
	);
	it.effect(
		"bulk quality has one Undo boundary and rolls back all targets after a later stale handle",
		() =>
			Effect.gen(function* () {
				const { document } = fixture(),
					session = yield* makeHistorySession(document),
					before = yield* session.snapshot;
				const chests = discoverPlacedChests(before.document),
					handles = chests.map((chest) => ({
						ownerId: chest.id,
						entityId: handle(before, chest.id, 0),
					}));
				yield* session.transact(setStorageQuality(handles, 4));
				const after = yield* session.snapshot;
				expect(
					readChests(after, testItemMetadata).map(
						(chest) => chest.slots[0]?.quality,
					),
				).toEqual([4, 4]);
				expect(after.entries).toHaveLength(1);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(before.document);
				expect(
					Result.isFailure(
						yield* Effect.result(
							session.transact(
								setStorageQuality(
									[
										required(handles[0]),
										{ ownerId: required(chests[1]).id, entityId: "stale" },
									],
									2,
								),
							),
						),
					),
				).toBe(true);
				expect((yield* session.snapshot).document).toEqual(before.document);
			}),
	);
	it.effect(
		"grows and shrinks a chest without moving items that fit in their slots",
		() =>
			Effect.gen(function* () {
				const { document } = fixture([[item("Wood"), null, item("Parsnip")]]),
					session = yield* makeHistorySession(document),
					before = yield* session.snapshot;
				const chest = required(discoverPlacedChests(before.document)[0]),
					id = handle(before, chest.id, 2);
				yield* session.execute([
					{ type: "chest-type", ownerId: chest.id, itemId: "BigStoneChest" },
				]);
				const big = yield* session.snapshot;
				expect(big.identities[chest.id]).toHaveLength(70);
				expect(handle(big, chest.id, 2)).toBe(id);
				expect(
					required(discoverPlacedChests(big.document)[0]).container,
				).toMatchObject({
					itemId: "BigStoneChest",
					items: [item("Wood"), null, item("Parsnip")],
					currentLidFrame: 329,
					customModData: { opaque: "007" },
				});
				yield* session.execute([
					{ type: "chest-type", ownerId: chest.id, itemId: "232" },
				]);
				const small = yield* session.snapshot;
				expect(small.identities[chest.id]).toHaveLength(36);
				expect(handle(small, chest.id, 2)).toBe(id);
				expect(
					required(discoverPlacedChests(small.document)[0]).container.items,
				).toEqual([item("Wood"), null, item("Parsnip")]);
				yield* session.undo;
				expect((yield* session.snapshot).identities).toEqual(big.identities);
			}),
	);
	it.effect(
		"protects mini-bin separate-wallet items and permits an empty-wallet expansion",
		() =>
			Effect.gen(function* () {
				for (const wallet of [
					undefined,
					[
						{
							key: 1n,
							value: [
								{ $type: "StardewValley.Object", itemId: "388", stack: 5 },
							],
						},
					],
				]) {
					const { document, chests } = fixture([[]]);
					Object.assign(required(chests[0]), {
						itemId: "248",
						specialChestType: "MiniShippingBin",
						...(wallet ? { separateWalletItems: wallet } : {}),
					});
					const session = yield* makeHistorySession(document),
						before = yield* session.snapshot,
						chest = required(discoverPlacedChests(before.document)[0]);
					const result = yield* Effect.result(
						session.execute([
							{ type: "chest-type", ownerId: chest.id, itemId: "130" },
						]),
					);
					if (wallet) {
						expect(Result.isFailure(result)).toBe(true);
						expect(yield* session.snapshot).toEqual(before);
					} else {
						expect(Result.isSuccess(result)).toBe(true);
						expect((yield* session.snapshot).identities[chest.id]).toHaveLength(
							36,
						);
					}
				}
			}),
	);
	it.effect(
		"searches item contents across containers without mutating the views",
		() =>
			Effect.gen(function* () {
				const { document } = fixture(),
					session = yield* makeHistorySession(document),
					before = yield* session.snapshot,
					views = readChests(before, testItemMetadata),
					original = structuredClone(views);
				expect(searchStorage(views, "  pArSnIp  ")).toHaveLength(2);
				expect(searchStorage(views, "388")).toHaveLength(1);
				expect(views).toEqual(original);
			}),
	);
	it.effect(
		"discovers fridge, explicit machine roots and building storage without changing existing owner paths",
		() =>
			Effect.gen(function* () {
				const { document } = fixture([[item("Wood")]]);
				const placed = required(discoverPlacedChests(document)[0]);
				const make = (name: string) => ({
					$type: "StardewValley.Objects.Chest" as const,
					name,
					playerChest: true,
					itemId: "130",
					specialChestType: "None",
					items: [item("Parsnip")],
					testMetadataitems: { opaque: "keep" },
					customModData: { unknown: "007" },
				});
				const fridge = { ...make("Fridge"), fridge: true },
					machine = make("Input"),
					held = make("Output"),
					building = make("Mill storage");
				document.SaveGame.locations = [
					{
						$type: "StardewValley.Farm",
						name: "Farm",
						objects: [
							{
								key: { X: 3, Y: 7 },
								value: {
									...placed.container,
									$type: "StardewValley.Objects.Chest",
								},
							},
							{
								key: { X: 4, Y: 7 },
								value: {
									$type: "StardewValley.Object",
									name: "Machine",
									Chest: machine,
									heldObject: held,
								},
							},
						],
						buildings: [
							{
								$type: "StardewValley.Buildings.Building",
								buildingType: "Mill",
								buildingChests: [building],
							},
						],
					},
					{
						$type: "StardewValley.Locations.FarmHouse",
						name: "FarmHouse",
						fridge,
					},
				];
				const original = structuredClone(document),
					session = yield* makeHistorySession(document),
					before = yield* session.snapshot;
				const found = discoverPlacedChests(before.document);
				expect(found).toHaveLength(4);
				expect(found[0]?.id).toBe(placed.id);
				expect(found.map((chest) => chest.source)).toEqual([
					"chest",
					"machine",
					"building",
					"fridge",
				]);
				expect(before.document).toEqual(original);
				for (const chest of found.slice(1)) {
					expect(
						readChests(before, testItemMetadata).find(
							(view) => view.ownerId === chest.id,
						)?.storage?.typeId,
					).toBeUndefined();
					expect(
						Result.isFailure(
							yield* Effect.result(
								session.execute([
									{ type: "chest-type", ownerId: chest.id, itemId: "BigChest" },
								]),
							),
						),
					).toBe(true);
				}
				const targets = found.slice(1).map((chest) => ({
					ownerId: chest.id,
					entityId: handle(before, chest.id, 0),
				}));
				yield* session.transact(setStorageQuality(targets, 2));
				const edited = yield* session.snapshot;
				for (const chest of discoverPlacedChests(edited.document).slice(1)) {
					expect(chest.slots[0]).toMatchObject({ quality: 2 });
					expect(chest.container).toMatchObject({
						items: [{ quality: 2 }],
						testMetadataitems: { opaque: "keep" },
						customModData: { unknown: "007" },
					});
				}
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(original);
				const from = required(found.find((chest) => chest.source === "fridge")),
					to = required(found.find((chest) => chest.source === "building")),
					id = handle(before, from.id, 0);
				yield* session.execute([
					{
						type: "inventory-transfer",
						ownerId: to.id,
						sources: [{ ownerId: from.id, entityId: id }],
					},
				]);
				const transferred = yield* session.snapshot;
				expect(transferred.identities[to.id]).toContain(id);
				expect(
					required(
						discoverPlacedChests(transferred.document).find(
							(chest) => chest.id === from.id,
						),
					).container.items,
				).toEqual([]);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(original);
				yield* session.redo;
				expect((yield* session.snapshot).identities).toEqual(
					transferred.identities,
				);
			}),
	);
	it.effect(
		"rejects downgrading a full big chest and preserves opaque type IDs during projection",
		() =>
			Effect.gen(function* () {
				const { document, chests } = fixture([
					Array.from({ length: 37 }, () => item("Wood")),
				]);
				Object.assign(required(chests[0]), {
					itemId: "BigChest",
					specialChestType: "BigChest",
				});
				const session = yield* makeHistorySession(document),
					before = yield* session.snapshot,
					chest = required(discoverPlacedChests(before.document)[0]);
				// Retain the counts for display without parsing a diagnostic string.
				const rejection = yield* Effect.flip(
					session.execute([
						{ type: "chest-type", ownerId: chest.id, itemId: "130" },
					]),
				);
				expect(rejection).toMatchObject({
					problem: { kind: "containerSpace", occupied: 37, capacity: 36 },
				});
				expect(yield* session.snapshot).toEqual(before);
				Object.assign(required(chests[0]), {
					itemId: { toString: "not callable" },
				});
				const opaque = yield* makeHistorySession(document);
				expect(
					readChests(yield* opaque.snapshot, testItemMetadata)[0]?.storage
						?.typeId,
				).toBeUndefined();
			}),
	);
	it.effect(
		"rejects structural edits to aliased raw chest owners without confusing their separate handles",
		() =>
			Effect.gen(function* () {
				const { document, chests } = fixture([[item("Parsnip"), item("Wood")]]),
					raw = required(chests[0]);
				document.SaveGame.locations = [
					{
						$type: "StardewValley.Farm",
						name: "Farm",
						objects: [0, 1].map((index) => ({
							key: { X: index, Y: 0 },
							value: raw,
						})),
					},
				];
				const session = yield* makeHistorySession(document),
					before = yield* session.snapshot,
					owners = discoverPlacedChests(before.document),
					first = required(owners[0]),
					second = required(owners[1]);
				expect(handle(before, first.id, 0)).not.toBe(
					handle(before, second.id, 0),
				);
				expect(
					Result.isFailure(
						yield* Effect.result(
							session.execute([
								{ type: "inventory-organize", ownerId: first.id },
							]),
						),
					),
				).toBe(true);
				expect(
					Result.isFailure(
						yield* Effect.result(
							session.execute([
								{
									type: "inventory-transfer",
									ownerId: first.id,
									sources: [
										{
											ownerId: second.id,
											entityId: handle(before, second.id, 0),
										},
									],
								},
							]),
						),
					),
				).toBe(true);
				expect(yield* session.snapshot).toEqual(before);
			}),
	);
});

it.effect.each(["absent", "array"] as const)(
	"organizing %s empty storage preserves exact XML and Redo",
	(representation) =>
		Effect.gen(function* () {
			const { document, chests } = fixture([[]]),
				chest = required(chests[0]);
			if (representation === "absent") Reflect.deleteProperty(chest, "items");
			const session = yield* makeHistorySession(document);
			yield* session.execute([{ type: "money", farmerId: "1", value: 99 }]);
			yield* session.undo;
			const before = yield* session.snapshot,
				ownerId = required(readChests(before, testItemMetadata)[0]).ownerId;
			yield* session.execute([{ type: "inventory-organize", ownerId }]);
			expect(yield* session.snapshot).toEqual(before);
			yield* session.redo;
			expect((yield* session.snapshot).document.SaveGame.player.money).toBe(99);
		}),
);
