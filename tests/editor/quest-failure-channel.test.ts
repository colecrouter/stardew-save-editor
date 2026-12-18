import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { expect, vi } from "vitest";

import {
	QuestInvalid,
	setQuest,
} from "../../src/lib/editor/quests/quest-operations.ts";
import { storyQuestsResource } from "../../src/lib/editor/quests/story-quests.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";

// Recursive completion can reject after updating counters, flags and a generated
// follow-up. This remains an expected domain failure, and none of that staging
// may replace the document or consume the redo branch.
it.effect(
	"keeps late recursive validation failures in Effect and preserves the whole history",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			Object.assign(document.SaveGame, {
				constructedBuildings: ["Coop", null],
			});
			Object.assign(document.SaveGame.player, {
				questLog: [
					{
						$type: "StardewValley.Quests.Quest",
						id: "parent",
						_questTitle: "Parent quest",
						questType: 1,
						completed: false,
						dailyQuest: true,
						destroy: false,
						canBeCancelled: true,
						moneyReward: 100,
						daysLeft: 1,
						nextQuests: ["7"],
					},
				],
				stats: {
					Values: [
						{
							key: "BillboardQuestsDone",
							value: 2,
						},
					],
				},
				mailReceived: [],
				activeDialogueEvents: [{ key: "5", value: 4 }],
				previousActiveDialogueEvents: [],
			});
			const session = yield* makeHistorySession(document);
			const target = { farmerId: "1", questKey: "id:parent" };
			yield* session.transact(
				setQuest({ ...target, kind: "reward", value: 200 }),
			);
			yield* session.undo;
			const before = yield* session.snapshot;
			expect(before.cursor).toBe(0);
			expect(before.entries).toHaveLength(1);
			const result = yield* Effect.result(
				session.transact(setQuest({ ...target, kind: "complete" })),
			);
			expect(Result.isFailure(result)).toBe(true);
			if (Result.isFailure(result)) {
				expect(result.failure).toBeInstanceOf(QuestInvalid);
				expect(result.failure.message).toBe(
					"The team's constructed-building history is unsupported.",
				);
			}
			const after = yield* session.snapshot;
			expect(after).toEqual(before);
		}),
);

it.effect(
	"keeps unrelated quests editable and preserves the save when definitions fail",
	() =>
		Effect.gen(function* () {
			const document = documentFixture();
			Object.assign(document.SaveGame.player, {
				questLog: [
					{
						$type: "StardewValley.Quests.Quest",
						id: "parent",
						moneyReward: 100,
						nextQuests: ["7"],
					},
					{
						$type: "StardewValley.Quests.Quest",
						id: "standalone",
						moneyReward: 100,
					},
				],
			});
			const session = yield* makeHistorySession(document);
			const story = vi
				.spyOn(storyQuestsResource, "promise", "get")
				.mockImplementation(() =>
					Promise.reject(new Error("Sample quest definitions unavailable")),
				);
			try {
				yield* session.transact(
					setQuest({
						farmerId: "1",
						questKey: "id:parent",
						kind: "reward",
						value: 200,
					}),
				);
				yield* session.transact(
					setQuest({
						farmerId: "1",
						questKey: "id:standalone",
						kind: "complete",
					}),
				);
				expect(story).not.toHaveBeenCalled();

				const before = yield* session.snapshot;
				const completion = yield* Effect.result(
					session.transact(
						setQuest({
							farmerId: "1",
							questKey: "id:parent",
							kind: "complete",
						}),
					),
				);
				expect(Result.isFailure(completion) && completion.failure.message).toBe(
					"Could not load quest follow-up definitions.",
				);
				expect(yield* session.snapshot).toEqual(before);
			} finally {
				story.mockRestore();
			}
		}),
);
