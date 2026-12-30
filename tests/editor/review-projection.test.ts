import { it } from "@effect/vitest";
import { Effect } from "effect";
import { expect } from "vitest";

import { setQiOrder } from "../../src/lib/editor/quests/qi-order-operations.ts";
import { qiOrderTemplatesResource } from "../../src/lib/editor/quests/qi-order-templates.ts";
import { presentReviewChange } from "../../src/lib/editor/review/review-presentation.ts";
import {
	isReviewPathCovered,
	projectReview,
} from "../../src/lib/editor/review/review-projection.ts";
import type { SaveDocument } from "../../src/lib/editor/session/domain.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history.ts";
import { TransactionDraft } from "../../src/lib/editor/session/transaction-draft.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";

const fixture = (): SaveDocument => calendarFarmFixture();

it.effect(
	"compares the final gold value with import rather than replaying intermediate edits",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			const original = document.SaveGame.player.money;
			const session = yield* makeHistorySession(document, { entries: 1 });
			const farmerId = String(document.SaveGame.player.UniqueMultiplayerID);
			yield* session.execute([{ type: "money", farmerId, value: 25000 }]);
			yield* session.execute([{ type: "money", farmerId, value: 30000 }]);
			const state = yield* session.snapshot;
			const review = projectReview(state, testItemMetadata);
			expect(state.dropped).toBeGreaterThan(0);
			expect(
				review.groups.find((group) => group.feature === "character")?.changes,
			).toEqual([
				{
					_tag: "FieldChanged",
					subject: document.SaveGame.player.name,
					label: "Gold",
					character: { field: "gold" },
					before: original,
					after: 30000,
				},
			]);
			expect(review.otherChanges).toEqual([]);
			// Returning to the imported value has no export summary even while history
			// still contains a deliberate edit and older actions have been evicted.
			yield* session.execute([{ type: "money", farmerId, value: original }]);
			expect(
				projectReview(yield* session.snapshot, testItemMetadata),
			).toMatchObject({
				groups: [],
				otherChanges: [],
			});
		}),
);

it.effect(
	"keeps unknown export writes visible and detached from the engine",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame, {
				customModData: { "name/with~escapes": "before" },
			});
			const session = yield* makeHistorySession(document);
			yield* session.transact(
				Effect.gen(function* () {
					const draft = yield* TransactionDraft;
					yield* draft.mutate((state) => {
						Object.assign(state.document.SaveGame, {
							customModData: { "name/with~escapes": "after" },
						});
					});
				}),
			);
			const state = yield* session.snapshot;
			const review = projectReview(state, testItemMetadata);
			expect(review.groups).toEqual([]);
			expect(review.otherChanges).toEqual([
				{
					op: "replace",
					path: "/SaveGame/customModData/name~1with~0escapes",
					value: "after",
				},
			]);
			const patch = review.otherChanges[0];
			if (!patch) throw new Error("Missing unknown patch");
			Object.assign(patch, { value: "public mutation" });
			expect(projectReview(state, testItemMetadata).otherChanges).toEqual([
				{
					op: "replace",
					path: "/SaveGame/customModData/name~1with~0escapes",
					value: "after",
				},
			]);
		}),
);

it.effect(
	"shows additions as domain entities and retains opaque side effects in technical fallback",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame.player, { questLog: [] });
			const session = yield* makeHistorySession(document);
			yield* session.transact(
				Effect.gen(function* () {
					const draft = yield* TransactionDraft;
					yield* draft.mutate((state) => {
						Object.assign(state.document.SaveGame.player, {
							questLog: [
								{
									$type: "StardewValley.Quests.Quest",
									id: "custom-review",
									_questTitle: "A new request",
									_questDescription: "Please help",
									_currentObjective: "Bring Wood",
									completed: false,
									dailyQuest: false,
									destroy: false,
									canBeCancelled: true,
									moneyReward: 100,
									daysLeft: 0,
									questType: 1,
									nextQuests: [],
									customModData: { opaque: "keep" },
								},
							],
						});
					});
				}),
			);
			const review = projectReview(yield* session.snapshot, testItemMetadata);
			expect(
				review.groups.find((group) => group.feature === "quests")?.changes,
			).toContainEqual({
				_tag: "EntityAdded",
				subject: document.SaveGame.player.name,
				label: "A new request",
				// Keep the custom ID and title available for language switches.
				quest: {
					kind: "quest-edit",
					id: "custom-review",
					title: "A new request",
					unknown: false,
					untitled: false,
					unnamed: false,
				},
				value: "Active",
			});
			expect(review.otherChanges.length).toBeGreaterThan(0);
		}),
);

it("never claims coalesced parents, escaped siblings or prefix-like array indices", () => {
	expect(
		isReviewPathCovered("/SaveGame/player", ["/SaveGame/player/money"]),
	).toBe(false);
	expect(
		isReviewPathCovered("/SaveGame/player/money", ["/SaveGame/player/money"]),
	).toBe(true);
	expect(
		isReviewPathCovered("/SaveGame/name~1inside/value", [
			"/SaveGame/name/inside",
		]),
	).toBe(false);
	expect(
		isReviewPathCovered("/SaveGame/name~1inside/value", [
			"/SaveGame/name~1inside",
		]),
	).toBe(true);
	expect(
		isReviewPathCovered("/SaveGame/items/10/name", ["/SaveGame/items/1"]),
	).toBe(false);
	expect(isReviewPathCovered("", ["/SaveGame/player"])).toBe(false);
});

it.effect(
	"does not let another recognised field hide an unsupported imported value",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame.player, {
				difficultyModifier: "unsupported before",
			});
			const session = yield* makeHistorySession(document);
			yield* session.transact(
				Effect.gen(function* () {
					const draft = yield* TransactionDraft;
					yield* draft.mutate((state) => {
						Object.assign(state.document.SaveGame.player, {
							farmName: "Changed farm",
							difficultyModifier: "unsupported after",
						});
					});
				}),
			);
			const review = projectReview(yield* session.snapshot, testItemMetadata);
			expect(
				review.groups.find((group) => group.feature === "farm")?.changes,
			).toContainEqual({
				_tag: "FieldChanged",
				subject: "Farm",
				label: "Farm name",
				farmField: "name",
				before: document.SaveGame.player.farmName,
				after: "Changed farm",
			});
			expect(review.otherChanges).toContainEqual({
				op: "replace",
				path: "/SaveGame/player/difficultyModifier",
				value: "unsupported after",
			});
		}),
);

it.effect(
	"reviews a supported guest beside an unclaimed farmer placeholder",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			const guest = structuredClone(document.SaveGame.player);
			guest.UniqueMultiplayerID = 2n;
			guest.name = "Guest";
			guest.money = 100;
			document.SaveGame.farmhands = [{ name: "", items: [] }, guest];
			const session = yield* makeHistorySession(document);
			yield* session.execute([{ type: "money", farmerId: "2", value: 200 }]);
			const review = projectReview(yield* session.snapshot, testItemMetadata);
			expect(
				review.groups.find((group) => group.feature === "character")?.changes,
			).toEqual([
				{
					_tag: "FieldChanged",
					subject: "Guest",
					label: "Gold",
					character: { field: "gold" },
					before: 100,
					after: 200,
				},
			]);
		}),
);

it.effect(
	"can resolve a Qi order name without changing the saved comparison",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame, {
				availableSpecialOrders: [{ questKey: "QiChallenge3", orderType: "Qi" }],
				specialOrders: [],
			});
			const session = yield* makeHistorySession(document);
			yield* session.transact(
				setQiOrder({ kind: "accept", key: "QiChallenge3" }),
			);

			const review = projectReview(yield* session.snapshot);
			const changes =
				review.groups.find((group) => group.feature === "qi")?.changes ?? [];
			const templates = yield* qiOrderTemplatesResource.load;
			expect(
				changes.map((change) => presentReviewChange(change).label),
			).toContain("QiChallenge3 · Status");
			expect(
				changes.map((change) => presentReviewChange(change, templates).label),
			).toContain("Let's Play A Game · Status");
		}),
);
