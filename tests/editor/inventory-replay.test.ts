import { it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Result } from "effect";
import { expect } from "vitest";

import { setInventoryItem } from "../../src/lib/editor/inventory/inventory-operations";
import { MutationError } from "../../src/lib/editor/session/domain";
import { makeHistorySession } from "../../src/lib/editor/session/history";
import { TransactionDraft } from "../../src/lib/editor/session/transaction-draft";
import { requireDefined, requireRecord } from "../helpers/assertions.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";

function fixture() {
	const document = documentFixture();
	const item = {
		$type: "StardewValley.Object" as const,
		itemId: "24",
		name: "Parsnip",
		bigCraftable: false,
		category: -75,
		stack: 3,
		quality: 0,
		customModData: { opaque: "007" },
	};
	document.SaveGame.player.items = [item];
	return { document, item };
}
function change(entityId: string, value = 8) {
	return setInventoryItem({
		ownerId: "1",
		entityId,
		property: "stack",
		value,
	});
}
function handle(state: { identities: Record<string, string[]> }) {
	const id = state.identities["1"]?.[0];
	if (id == null || id.length === 0)
		throw new Error("Missing fixture item identity");
	return id;
}

it.effect.each(["before", "after"] as const)(
	"rejects raw writes to another owner %s an approved item edit",
	(order) =>
		Effect.gen(function* () {
			const { document } = fixture();
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const raw = Effect.gen(function* () {
				const draft = yield* TransactionDraft;
				const snapshot = yield* draft.read;
				const hands = snapshot.state.document.SaveGame.farmhands;
				if (!Array.isArray(hands) || !hands[0])
					throw new Error("Missing guest");
				// The authorized host edit cannot approve changes to another owner,
				// even when that owner's inventory has no editable item handles.
				requireDefined(hands[0].items).push(null);
				yield* draft.replace(snapshot);
			});
			const result = yield* Effect.result(
				session.transact(
					Effect.gen(function* () {
						if (order === "before") yield* raw;
						yield* change(handle(before));
						if (order === "after") yield* raw;
					}),
				),
			);
			expect(Result.isFailure(result)).toBe(true);
			expect(yield* session.snapshot).toEqual(before);
		}),
);

it.effect(
	"preserves alias-driven writes across owners and unrelated saved data",
	() =>
		Effect.gen(function* () {
			const { document, item } = fixture();
			const hands = document.SaveGame.farmhands;
			if (!Array.isArray(hands) || !hands[0]) throw new Error("Missing guest");
			// Valid JSON-shaped graphs can share imported objects. Replay must follow
			// the same aliases as detached draft mutation, including outside inventory.
			hands[0].items = [item];
			Object.assign(document.SaveGame, { opaqueAlias: item });
			const session = yield* makeHistorySession(document);
			const before = yield* session.snapshot;
			const after = yield* session.transact(change(handle(before)));
			const expected = structuredClone(before.document);
			Object.assign(requireRecord(expected.SaveGame.player.items[0]), {
				stack: 8,
			});
			expect(after.document).toEqual(expected);
			expect(item.stack).toBe(3);
			expect((yield* session.undo).document).toEqual(before.document);
			expect((yield* session.redo).document).toEqual(after.document);
		}),
);

it.effect(
	"discards failed/interrupted authorization and retries against a fresh baseline",
	() =>
		Effect.gen(function* () {
			const session = yield* makeHistorySession(fixture().document);
			const before = yield* session.snapshot;
			const id = handle(before);
			const failed = yield* Effect.result(
				session.transact(
					Effect.gen(function* () {
						yield* change(id);
						return yield* new MutationError("Later child failed");
					}),
				),
			);
			expect(Result.isFailure(failed)).toBe(true);
			expect(yield* session.snapshot).toEqual(before);
			const staged = yield* Deferred.make<void>();
			const interrupted = yield* Effect.forkChild(
				session.transact(
					Effect.gen(function* () {
						yield* change(id);
						yield* Deferred.succeed(staged, undefined);
						return yield* Effect.never;
					}),
				),
			);
			yield* Deferred.await(staged);
			yield* Fiber.interrupt(interrupted);
			expect(yield* session.snapshot).toEqual(before);
			// A competing revision must discard the old attempt's replay authority.
			// Only the successful retry may publish, preserving the competing edit.
			const entered = yield* Deferred.make<void>();
			const release = yield* Deferred.make<void>();
			let attempts = 0;
			const retrying = yield* Effect.forkChild(
				session.transact(
					Effect.gen(function* () {
						attempts++;
						yield* change(id);
						yield* Deferred.succeed(entered, undefined);
						yield* Deferred.await(release);
					}),
				),
			);
			yield* Deferred.await(entered);
			yield* session.execute([{ type: "money", farmerId: "1", value: 99 }]);
			yield* Deferred.succeed(release, undefined);
			yield* Fiber.join(retrying);
			const after = yield* session.snapshot;
			expect(attempts).toBeGreaterThanOrEqual(2);
			expect(after.document.SaveGame.player.items[0]).toMatchObject({
				stack: 8,
			});
			expect(after.document.SaveGame.player.money).toBe(99);
			expect(after.entries).toHaveLength(2);
			const undo = yield* session.undo;
			expect(undo.document.SaveGame.player.items[0]).toMatchObject({
				stack: 3,
			});
			expect(undo.document.SaveGame.player.money).toBe(99);
			expect((yield* session.redo).document).toEqual(after.document);
		}),
);
