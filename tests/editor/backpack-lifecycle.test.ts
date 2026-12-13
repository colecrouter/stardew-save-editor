import { it } from "@effect/vitest";
import { Effect, Result, Schema } from "effect";
import { describe, expect } from "vitest";

import type { InventorySlotRequest } from "../../src/lib/editor/inventory/inventory-lifecycle.ts";
import { buildItemCatalog } from "../../src/lib/editor/inventory/item-catalog.ts";
import { itemConstructionResource } from "../../src/lib/editor/inventory/item-construction.svelte.ts";
import { itemMetadataResource } from "../../src/lib/editor/inventory/item-metadata.svelte.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history";
import { requireRecord } from "../helpers/assertions.ts";
import {
	exportDocument,
	malformedFixture,
	parser,
	tinyEditorFixture,
	tinyFixture,
} from "../helpers/editor-document.ts";
import {
	catalogEntries,
	createCatalogItem,
	searchCatalog,
} from "../helpers/item-catalog.ts";
import { openTestDocument } from "../helpers/open-editor.ts";

function required<A>(value: A | undefined): A {
	if (value === undefined) throw Error("Missing fixture handle");
	return value;
}

// These are construction defaults for new items, never assertions that imported
// counterparts should be normalized to the same fields or catalog values.
describe("proxy-free item catalog", () => {
	it("constructs plain records for every listed family without sharing mutable preview authority", () => {
		expect(catalogEntries.length).toBeGreaterThan(1000);
		expect(new Set(catalogEntries.map((entry) => entry.id)).size).toBe(
			catalogEntries.length,
		);
		expect(new Set(catalogEntries.map((entry) => entry.kind))).toEqual(
			new Set([
				"Object",
				"BigCraftable",
				"Boots",
				"Furniture",
				"Hat",
				"Mannequin",
				"Pants",
				"Shirt",
				"Tool",
				"Trinket",
				"Weapon",
			]),
		);
		for (const entry of catalogEntries) {
			const item = required(createCatalogItem(entry.id));
			expect(Schema.is(Schema.Json)(item)).toBe(true);
			expect(item.$type).toBeTruthy();
			expect(item.stack).toBe(1);
			expect(item).not.toBe(entry.raw);
		}
		const wood = required(catalogEntries.find((entry) => entry.id === "Wood"));
		Object.assign(wood.raw, { customModData: { injected: "no" } });
		expect(createCatalogItem("Wood")).not.toHaveProperty("modData");
		Reflect.deleteProperty(wood.raw, "customModData");
	});
	it("uses its supplied metadata for browsing, visuals and creation", async () => {
		const [metadata, defaults] = await Promise.all([
			itemMetadataResource.promise,
			itemConstructionResource.defaultsPromise,
		]);
		const smokedSalmon = required(metadata.byName.get("Smoked Salmon"));
		// Give the factory a distinct lookup name and omit the fish's ingredient
		// icon. Consulting the ambient editor catalog would undo either change.
		const id = "Fixture smoked salmon";
		const catalog = buildItemCatalog(
			{
				...metadata,
				byName: new Map([[id, smokedSalmon]]),
				objects: new Map(),
			},
			defaults,
		);
		expect(catalog.catalogChoices.map((choice) => choice.id)).toEqual([id]);
		expect(catalog.catalogChoices[0]?.visual).toBeUndefined();
		expect(catalog.createCatalogItem(id)).toMatchObject({
			itemId: "SmokedFish",
			preserve: "SmokedFish",
		});
	});

	it("retains game-specific object, tool, boots and preserved-product construction fields", () => {
		expect(createCatalogItem("Parsnip")).toMatchObject({
			$type: "StardewValley.Object",
			itemId: "24",
			bigCraftable: false,
			category: -75,
			quality: 0,
		});
		expect(createCatalogItem("Sneakers")).toMatchObject({
			$type: "StardewValley.Objects.Boots",
			defenseBonus: 1,
			immunityBonus: 0,
		});
		expect(createCatalogItem("Iridium Watering Can")).toMatchObject({
			$type: "StardewValley.Tools.WateringCan",
			upgradeLevel: 4,
			isBottomless: false,
			IsBottomless: false,
		});
		const flavored = required(
			catalogEntries.find(
				(entry) =>
					entry.raw.preserve === "Wine" &&
					entry.raw.preservedParentSheetIndex !== undefined,
			),
		);
		expect(createCatalogItem(flavored.id)).toMatchObject({
			preserve: "Wine",
			preservedParentSheetIndex: flavored.raw.preservedParentSheetIndex,
		});
		const colored = required(
			catalogEntries.find(
				(entry) => entry.raw.$type === "StardewValley.Objects.ColoredObject",
			),
		);
		// Vitest types asymmetric matchers as any. Keep expected matcher values
		// unknown so they cannot weaken the surrounding saved-data assertions.
		expect(createCatalogItem(colored.id)).toMatchObject({
			color: {
				R: expect.any(Number) as unknown,
				G: expect.any(Number) as unknown,
				B: expect.any(Number) as unknown,
				A: 255,
			},
		});
		expect(createCatalogItem("not a catalog choice")).toBeUndefined();
		for (const name of [
			"Copper Trash Can",
			"Chest",
			"Big Chest",
			"Garden Pot",
			"Cask",
			"Crab Pot",
			"Slingshot",
			"Oak Table",
		])
			expect(createCatalogItem(name)).toBeUndefined();
		expect(createCatalogItem("Advanced Iridium Rod")).toMatchObject({
			$type: "StardewValley.Tools.FishingRod",
			upgradeLevel: 4,
			initialParentTileIndex: 17,
			numAttachmentSlots: 3,
			attachments: [null, null, null],
		});
		expect(createCatalogItem("Small Crystal")).toMatchObject({
			furniture_type: 8,
			boundingBox: { Width: 64, Height: 64 },
			defaultBoundingBox: { Width: 64, Height: 64 },
		});
		expect(createCatalogItem("Iridium Pan")).toMatchObject({
			$type: "StardewValley.Tools.Pan",
			upgradeLevel: 4,
		});
		expect(createCatalogItem("Smoked Goby")).toMatchObject({
			preserve: "SmokedFish",
			preservedParentSheetIndex: "Goby",
		});
		expect(createCatalogItem("Powdermelon Wine")).toMatchObject({
			preserve: "Wine",
			preservedParentSheetIndex: "Powdermelon",
		});
	});
	it("finds qualified and unqualified IDs, ranks exact names first and keeps flavored IDs distinct", () => {
		expect(searchCatalog("wood")[0]?.id).toBe("Wood");
		expect(searchCatalog("388").some((entry) => entry.id === "Wood")).toBe(
			true,
		);
		expect(
			searchCatalog("(BC)12").every((entry) => entry.qualifiedId === "(BC)12"),
		).toBe(true);
		expect(searchCatalog("ring").length).toBeGreaterThan(4);
		expect(
			searchCatalog("", "Boots").every((entry) => entry.kind === "Boots"),
		).toBe(true);
		const flavors = catalogEntries.filter(
			(entry) => entry.raw.preserve === "Wine",
		);
		expect(new Set(flavors.map((entry) => entry.id)).size).toBe(flavors.length);
		expect(
			new Set(flavors.map((entry) => entry.qualifiedId)).size,
		).toBeLessThan(flavors.length);
	});
});

describe("backpack creation and removal", () => {
	it.effect(
		"adds only into the selected empty entity, exports exact defaults and restores original nil representation on Undo",
		() =>
			Effect.gen(function* () {
				const document = tinyFixture();
				document.SaveGame.player.items[1] = null;
				const session = yield* makeHistorySession(document);
				const before = yield* session.snapshot;
				const empty = required(before.identities["1"]?.[1]);
				yield* session.execute([
					{
						type: "backpack-add",
						ownerId: "1",
						entityId: empty,
						catalogId: "Parsnip",
					},
				]);
				const added = yield* session.snapshot;
				expect(added.document.SaveGame.player.items[1]).toEqual(
					createCatalogItem("Parsnip"),
				);
				expect(added.identities["1"]?.[1]).not.toBe(empty);
				const expected = structuredClone(document);
				expected.SaveGame.player.items[1] = required(
					createCatalogItem("Parsnip"),
				);
				expect(added.document).toEqual(expected);
				expect(parser.parse(exportDocument(added.document))).toEqual(
					parser.parse(exportDocument(expected)),
				);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(document);
				expect((yield* session.snapshot).identities).toEqual(before.identities);
				yield* session.redo;
				expect((yield* session.snapshot).document).toEqual(added.document);
				expect((yield* session.snapshot).identities).toEqual(added.identities);
			}),
	);
	it.effect(
		"removes opaque items as a whole and Undo restores every field and identity",
		() =>
			Effect.gen(function* () {
				const document = tinyFixture();
				document.SaveGame.player.items[0] = {
					$type: "$unknown",
					$xmlType: { name: "ModdedItem", namespace: "" },
					itemId: "mystery",
					payload: { nested: ["0007", 7] },
					quality: 3,
				};
				const session = yield* makeHistorySession(document);
				const before = yield* session.snapshot;
				const entityId = required(before.identities["1"]?.[0]);
				yield* session.execute([
					{ type: "backpack-remove", ownerId: "1", entityId },
				]);
				const removed = yield* session.snapshot;
				expect(removed.document.SaveGame.player.items[0]).toEqual(null);
				expect(removed.identities["1"]?.[0]).not.toBe(entityId);
				expect(removed.document.SaveGame.player.items.slice(1)).toEqual(
					document.SaveGame.player.items.slice(1),
				);
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(document);
				expect((yield* session.snapshot).identities).toEqual(before.identities);
			}),
	);
	it.effect(
		"rejects occupied, stale, wrong-owner and unknown-catalog requests without touching history or redo",
		() =>
			Effect.gen(function* () {
				const session = yield* makeHistorySession(tinyFixture());
				const before = yield* session.snapshot;
				const empty = required(before.identities["1"]?.[1]);
				const occupied = required(before.identities["1"]?.[0]);
				for (const request of [
					{
						type: "backpack-add",
						ownerId: "1",
						entityId: occupied,
						catalogId: "Wood",
					},
					{
						type: "backpack-add",
						ownerId: "1",
						entityId: empty,
						catalogId: "unknown",
					},
					{
						type: "backpack-add",
						ownerId: "2",
						entityId: empty,
						catalogId: "Wood",
					},
					{ type: "backpack-remove", ownerId: "1", entityId: empty },
					{ type: "backpack-remove", ownerId: "1", entityId: "item:stale" },
				] satisfies InventorySlotRequest[]) {
					expect(
						Result.isFailure(yield* Effect.result(session.execute([request]))),
					).toBe(true);
					expect(yield* session.snapshot).toEqual(before);
				}
				yield* session.execute([
					{
						type: "backpack-add",
						ownerId: "1",
						entityId: empty,
						catalogId: "Wood",
					},
				]);
				const added = yield* session.snapshot;
				expect(
					Result.isFailure(
						yield* Effect.result(
							session.execute([
								{
									type: "backpack-add",
									ownerId: "1",
									entityId: empty,
									catalogId: "Parsnip",
								},
							]),
						),
					),
				).toBe(true);
				expect(yield* session.snapshot).toEqual(added);
				yield* session.undo;
				const undone = yield* session.snapshot;
				expect(
					Result.isFailure(
						yield* Effect.result(
							session.execute([
								{
									type: "backpack-remove",
									ownerId: "1",
									entityId: required(added.identities["1"]?.[1]),
								},
							]),
						),
					),
				).toBe(true);
				expect(yield* session.snapshot).toEqual(undone);
				yield* session.redo;
				expect((yield* session.snapshot).document).toEqual(added.document);
			}),
	);
	it.effect(
		"resolves empty and occupied handles through reorder and preserves malformed unrelated owners",
		() =>
			Effect.gen(function* () {
				const document = tinyFixture();
				document.SaveGame.farmhands = [
					malformedFixture<never>([
						null,
						{ UniqueMultiplayerID: { toString: 0 }, items: "opaque" },
					]),
				];
				const session = yield* makeHistorySession(document);
				const before = yield* session.snapshot;
				const empty = required(before.identities["1"]?.[1]);
				yield* session.execute([
					{ type: "reorder", ownerId: "1", order: [1, 2, 0] },
				]);
				yield* session.execute([
					{
						type: "backpack-add",
						ownerId: "1",
						entityId: empty,
						catalogId: "Parsnip",
					},
				]);
				const added = yield* session.snapshot;
				expect(added.document.SaveGame.player.items[0]).toMatchObject({
					name: "Parsnip",
				});
				expect(added.document.SaveGame.farmhands).toEqual(
					document.SaveGame.farmhands,
				);
				yield* session.execute([
					{
						type: "backpack-remove",
						ownerId: "1",
						entityId: required(added.identities["1"]?.[0]),
					},
				]);
				expect(
					(yield* session.snapshot).document.SaveGame.player.items[0],
				).toEqual(null);
			}),
	);
	it.effect(
		"validates own schema fields and rolls back a compound request if a later slot operation fails",
		() =>
			Effect.gen(function* () {
				const session = yield* makeHistorySession(tinyFixture());
				const before = yield* session.snapshot;
				const empty = required(before.identities["1"]?.[1]);
				const inherited = requireRecord(
					Object.create({
						ownerId: "1",
						entityId: empty,
						catalogId: "Wood",
					}),
				);
				inherited["type"] = "backpack-add";
				const failed = yield* Effect.result(
					session.execute([
						{
							type: "backpack-add",
							ownerId: "1",
							entityId: empty,
							catalogId: "Wood",
						},
						{
							type: "backpack-add",
							ownerId: "1",
							entityId: empty,
							catalogId: "Parsnip",
						},
					]),
				);
				expect(Result.isFailure(failed)).toBe(true);
				expect(yield* session.snapshot).toEqual(before);
				expect(
					Result.isFailure(
						yield* Effect.result(
							session.execute([
								malformedFixture<Parameters<typeof session.execute>[0][number]>(
									inherited,
								),
							]),
						),
					),
				).toBe(true);
				expect(yield* session.snapshot).toEqual(before);
			}),
	);
});

// The command returns its own committed handle pair even when Undo is already
// queued behind it. UI selection can follow that lineage without a racy reread.
// A minimal projected document isolates queue ordering from XML import costs.
it("returns exact replacement lineage before a queued Undo and preserves raw instances", async () => {
	const original = tinyEditorFixture();
	const farmerId = String(original.SaveGame.player.UniqueMultiplayerID);
	const slot = original.SaveGame.player.items.findIndex(
		(item) => item === null,
	);
	if (slot < 0) throw Error("Expected empty fixture slot");
	const opened = await openTestDocument(
		original,
		{},
		{ validateExport: false },
	);
	try {
		const before = await opened.model.snapshot();
		const empty = required(before.identities[farmerId]?.[slot]);
		const addition = opened.model.commands.changeInventorySlot({
			type: "backpack-add",
			ownerId: farmerId,
			entityId: empty,
			catalogId: "Wood",
		});
		const undo = opened.model.commands.undo();
		const result = await addition;
		expect(result && Result.isSuccess(result)).toBe(true);
		if (!result || Result.isFailure(result))
			throw Error("Expected successful slot replacement");
		expect(result.success).toMatchObject({
			ownerId: farmerId,
			previousEntityId: empty,
		});
		expect(result.success.entityId).not.toBe(empty);
		await undo;
		expect((await opened.model.snapshot()).identities[farmerId]?.[slot]).toBe(
			empty,
		);
		await opened.model.commands.redo();
		expect((await opened.model.snapshot()).identities[farmerId]?.[slot]).toBe(
			result.success.entityId,
		);
		const removal = await opened.model.commands.changeInventorySlot({
			type: "backpack-remove",
			ownerId: farmerId,
			entityId: result.success.entityId,
		});
		expect(removal && Result.isSuccess(removal)).toBe(true);
		if (!removal || Result.isFailure(removal))
			throw Error("Expected successful removal");
		expect(removal.success.previousEntityId).toBe(result.success.entityId);
		expect((await opened.model.snapshot()).identities[farmerId]?.[slot]).toBe(
			removal.success.entityId,
		);
	} finally {
		await opened.close();
	}
});
