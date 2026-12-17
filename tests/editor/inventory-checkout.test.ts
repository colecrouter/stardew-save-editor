import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { expect, vi } from "vitest";

import { setInventoryItem } from "../../src/lib/editor/inventory/inventory-operations";
import type * as ItemCatalog from "../../src/lib/editor/inventory/item-identity.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history";
import { TransactionDraft } from "../../src/lib/editor/session/transaction-draft";
import { setStorageQuality } from "../../src/lib/editor/storage/storage-operations";
import { documentFixture } from "../helpers/fixtures/document.ts";

// Catalog resolution happens after checkout and can yield on module loading.
// Intercept that boundary to exercise interleaved writes deterministically.
const catalogHook = vi.hoisted(() => ({
	run: undefined as ((item: unknown) => void) | undefined,
}));
vi.mock(
	"../../src/lib/editor/inventory/item-identity.ts",
	async (importOriginal) => {
		const actual = await importOriginal<typeof ItemCatalog>();
		return {
			...actual,
			resolveCatalogItem: (
				...args: Parameters<typeof actual.resolveCatalogItem>
			) => {
				const run = catalogHook.run;
				catalogHook.run = undefined;
				run?.(args[0]);
				return actual.resolveCatalogItem(...args);
			},
		};
	},
);

function fixture() {
	const document = documentFixture();
	document.SaveGame.player.items = [
		{
			$type: "StardewValley.Object",
			itemId: "24",
			name: "Parsnip",
			bigCraftable: false,
			category: -75,
			stack: 3,
			quality: 0,
			customModData: { opaque: "007" },
		},
	];
	return document;
}

it.effect.each([8, 3])(
	"rejects a stale checkout even when requested quantity %i looks unchanged",
	(value) =>
		Effect.gen(function* () {
			const session = yield* makeHistorySession(fixture());
			const before = yield* session.snapshot;
			const entityId = before.identities["1"]?.[0];
			if (entityId == null || entityId.length === 0)
				throw new Error("Missing fixture identity");
			const after = yield* session.transact(
				Effect.gen(function* () {
					const draft = yield* TransactionDraft;
					const services = yield* Effect.context();
					catalogHook.run = () => {
						// The competing edit changes the same draft after checkout and before
						// apply. It must survive when the caller handles the stale item failure.
						Effect.runSyncWith(services)(
							draft.mutate((writer) => {
								writer.document.SaveGame.player.money = 99;
							}),
						);
					};
					const result = yield* Effect.result(
						setInventoryItem({
							ownerId: "1",
							entityId,
							property: "stack",
							value,
						}),
					);
					expect(Result.isFailure(result)).toBe(true);
					if (Result.isFailure(result))
						expect(result.failure._tag).toBe("MutationError");
				}),
			);
			expect(after.document.SaveGame.player.money).toBe(99);
			expect(after.document.SaveGame.player.items[0]).toMatchObject({
				stack: 3,
			});
			expect(after.entries).toHaveLength(1);
			expect((yield* session.undo).document).toEqual(before.document);
			expect((yield* session.redo).document).toEqual(after.document);
		}),
);

it.effect("detaches checkout data before metadata handling can modify it", () =>
	Effect.gen(function* () {
		const session = yield* makeHistorySession(fixture());
		const before = yield* session.snapshot;
		const entityId = before.identities["1"]?.[0];
		if (entityId == null || entityId.length === 0)
			throw new Error("Missing fixture identity");
		catalogHook.run = (item) => {
			if (item === null || typeof item !== "object")
				throw new Error("Missing checkout item");
			// A metadata consumer accidentally modifying its input must affect only
			// that detached checkout, never the baseline or fields outside its patch.
			Object.assign(item, {
				customModData: { opaque: "changed detached input" },
			});
		};
		const after = yield* session.transact(
			setInventoryItem({
				ownerId: "1",
				entityId,
				property: "stack",
				value: 8,
			}),
		);
		expect(after.document.SaveGame.player.items[0]).toMatchObject({
			stack: 8,
			customModData: { opaque: "007" },
		});
		expect((yield* session.undo).document).toEqual(before.document);
	}),
);

// Metadata may yield or synchronously invoke another domain program. A quality
// batch must compare-and-set its single checkout even when all values are no-ops.
it.effect.each([0, 4])(
	"rejects a stale batch checkout for requested quality %i without partial writes",
	(value) =>
		Effect.gen(function* () {
			const document = fixture();
			const session = yield* makeHistorySession(document),
				before = yield* session.snapshot,
				entityId = handleFor(before);
			const after = yield* session.transact(
				Effect.gen(function* () {
					const draft = yield* TransactionDraft,
						services = yield* Effect.context();
					catalogHook.run = () => {
						Effect.runSyncWith(services)(
							draft.mutate((state) => {
								state.document.SaveGame.player.money = 99;
							}),
						);
					};
					const result = yield* Effect.result(
						setStorageQuality([{ ownerId: "1", entityId }], value),
					);
					expect(Result.isFailure(result)).toBe(true);
					if (Result.isFailure(result))
						expect(result.failure._tag).toBe("MutationError");
				}),
			);
			expect(after.document.SaveGame.player.money).toBe(99);
			expect(after.document.SaveGame.player.items[0]).toMatchObject({
				quality: 0,
			});
			expect((yield* session.undo).document).toEqual(before.document);
		}),
);
function handleFor(state: { identities: Record<string, string[]> }) {
	const id = state.identities["1"]?.[0];
	if (id == null || id.length === 0)
		throw new Error("Missing fixture identity");
	return id;
}
