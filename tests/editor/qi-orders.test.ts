import { it } from "@effect/vitest";
import { Effect } from "effect";
import { describe, expect, vi } from "vitest";

import type { EditorGame } from "$lib/editor/session/domain.ts";

import {
	readQiOrders as readBoard,
	setQiOrder,
} from "../../src/lib/editor/quests/qi-order-operations.ts";
import { qiOrderTemplatesResource } from "../../src/lib/editor/quests/qi-order-templates.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";

const definitions = await qiOrderTemplatesResource.promise;
const readQiOrders = (document: Parameters<typeof readBoard>[0]) =>
	readBoard(document, definitions);

function fixture(
	board: EditorGame["availableSpecialOrders"] = [],
	active: EditorGame["specialOrders"] = [],
) {
	const document = documentFixture();
	Object.assign(document.SaveGame, {
		year: 2,
		currentSeason: "summer",
		dayOfMonth: 12,
		availableSpecialOrders: board,
		specialOrders: active,
		minesDifficulty: 2,
		skullCavesDifficulty: 1,
		mine_lowestLevelReachedForOrder: 55,
	});
	return document;
}
type Order = NonNullable<NonNullable<EditorGame["specialOrders"]>[number]>;
const offered = (key: string): Order => ({
	questKey: key,
	orderType: "Qi",
	questState: "InProgress",
	opaque: "007",
});
const inProgress = (key: string, rule: string, applied = true): Order => ({
	...offered(key),
	specialRule: rule,
	appliedSpecialRules: applied,
	dueDate: 155,
	participantsIDs: [{ key: 44n, value: true }],
	objectives: [
		{
			$type: "StardewValley.SpecialOrders.Objectives.CollectObjective",
			currentCount: 3,
			opaque: "keep",
		},
	],
});
describe("Qi order transactions", () => {
	it("preserves absent order keys and opaque metadata during projection", () => {
		const document = fixture([
			{ orderType: "Town", modQuestKey: { toString: "opaque" } },
		]);
		const before = structuredClone(document);
		expect(readQiOrders(document).offeredCount).toBe(0);
		expect(document).toEqual(before);
	});
	it("does not normalize empty, singleton or nil-slot lists while viewing", () => {
		for (const board of [[], [null], [offered("QiChallenge3")]]) {
			const document = fixture(board);
			const before = structuredClone(document);
			readQiOrders(document);
			expect(document).toEqual(before);
		}
	});
	it.effect(
		"rejects a catalog load failure without changing the saved board",
		() =>
			Effect.gen(function* () {
				const session = yield* makeHistorySession(
					fixture([offered("QiChallenge3")]),
				);
				const before = yield* session.snapshot;
				const resource = vi
					.spyOn(qiOrderTemplatesResource, "promise", "get")
					.mockImplementation(() =>
						Promise.reject(new Error("Sample Qi order templates unavailable")),
					);
				try {
					const result = yield* Effect.result(
						session.transact(
							setQiOrder({ kind: "accept", key: "QiChallenge3" }),
						),
					);
					expect(result._tag === "Failure" && result.failure.message).toBe(
						"Could not load Qi order templates.",
					);
					expect(yield* session.snapshot).toEqual(before);
				} finally {
					resource.mockRestore();
				}
			}),
	);
	it.effect(
		"offers two challenges, rejects a third, and restores exact board containers with Undo/Redo",
		() =>
			Effect.gen(function* () {
				const document = fixture();
				const session = yield* makeHistorySession(document);
				yield* session.transact(
					setQiOrder({ kind: "offer", key: "QiChallenge3", value: true }),
				);
				yield* session.transact(
					setQiOrder({ kind: "offer", key: "QiChallenge4", value: true }),
				);
				const before = yield* session.snapshot;
				const rejected = yield* Effect.result(
					session.transact(
						setQiOrder({ kind: "offer", key: "QiChallenge5", value: true }),
					),
				);
				expect(rejected._tag).toBe("Failure");
				expect((yield* session.snapshot).document).toEqual(before.document);
				yield* session.undo;
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(document);
				yield* session.redo;
				yield* session.redo;
				expect((yield* session.snapshot).document).toEqual(before.document);
			}),
	);
	it.effect(
		"accepts atomically with legacy board eviction, preserving unrelated orders and exact Undo",
		() =>
			Effect.gen(function* () {
				const board = [
					offered("QiChallenge3"),
					offered("QiChallenge4"),
					{ questKey: "TownOrder", orderType: "" },
				];
				const document = fixture(board);
				Object.assign(document.SaveGame, { boardMetadata: { opaque: "keep" } });
				const session = yield* makeHistorySession(document);
				yield* session.transact(
					setQiOrder({ kind: "accept", key: "QiChallenge5" }),
				);
				const after = yield* session.snapshot;
				expect(
					readQiOrders(after.document).rows.find(
						(row) => row.key === "QiChallenge5",
					)?.state,
				).toBe("InProgress");
				expect(after.document.SaveGame).toMatchObject({
					availableSpecialOrders: [
						offered("QiChallenge4"),
						{ questKey: "TownOrder", orderType: "" },
					],
					boardMetadata: { opaque: "keep" },
					specialOrders: [
						{
							questKey: "QiChallenge5",
							appliedSpecialRules: false,
							seenParticipantsIDs: [],
							unclaimedRewardsIDs: [],
						},
					],
				});
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(document);
			}),
	);
	it.effect(
		"uses game-aligned weekly/monthly deadlines and serializes the supported fixture templates",
		() =>
			Effect.gen(function* () {
				for (const template of definitions.values()) {
					const document = fixture();
					const row = readQiOrders(document).rows.find(
						(candidateRow) => candidateRow.key === template.questKey,
					);
					if (row?.acceptAvailable !== true) {
						// Unimplemented game objectives must never become invalid new XML.
						expect(row?.reason).toBe(
							"This challenge cannot be created by this editor.",
						);
						continue;
					}
					const session = yield* makeHistorySession(document);
					yield* session.transact(
						setQiOrder({ kind: "accept", key: template.questKey }),
					);
					const after = yield* session.snapshot;
					// Summer 12 year2 is total day151. Current week starts147, season140.
					const due =
						template.duration === "Month"
							? 168
							: template.duration === "Week"
								? 154
								: template.duration === "TwoWeeks"
									? 161
									: 151 + template.durationDays;
					expect(
						readQiOrders(after.document).rows.find(
							(candidateRow) => candidateRow.key === template.questKey,
						)?.dueDate,
					).toBe(due);
					const parsed = parser.parse(exportDocument(after.document));
					expect(
						readQiOrders(parsed).rows.find(
							(candidateRow) => candidateRow.key === template.questKey,
						)?.state,
					).toBe("InProgress");
				}
			}),
	);
	it.effect(
		"cancels difficulty contributions once and retains other rule/shrine sources with exact Undo",
		() =>
			Effect.gen(function* () {
				const current = inProgress("QiChallenge9", "MINE_HARD");
				const town = inProgress("TownOrder", "OTHER");
				const document = fixture([], [current, town]);
				const session = yield* makeHistorySession(document);
				yield* session.transact(
					setQiOrder({ kind: "cancel", key: "QiChallenge9" }),
				);
				expect((yield* session.snapshot).document.SaveGame).toMatchObject({
					minesDifficulty: 1,
					mine_lowestLevelReachedForOrder: -1,
					specialOrders: [town],
				});
				yield* session.undo;
				expect((yield* session.snapshot).document).toEqual(document);
				const shared = fixture(
					[],
					[current, inProgress("OtherModdedQi", "MINE_HARD")],
				);
				const second = yield* makeHistorySession(shared);
				yield* second.transact(
					setQiOrder({ kind: "cancel", key: "QiChallenge9" }),
				);
				expect((yield* second.snapshot).document.SaveGame).toMatchObject({
					minesDifficulty: 2,
					mine_lowestLevelReachedForOrder: 55,
				});
			}),
	);
	it.effect(
		"retains terminal, duplicate, unknown, nil and incomplete targets unchanged",
		() =>
			Effect.gen(function* () {
				// Absence is decoded optional state; an explicit undefined property is
				// not a saved value and must not bypass the history ownership boundary.
				const incomplete = inProgress("QiChallenge3", "MINE_HARD");
				delete incomplete.appliedSpecialRules;
				for (const document of [
					fixture(
						[],
						[
							{
								...inProgress("QiChallenge3", ""),
								questState: "Complete",
							},
						],
					),
					fixture(
						[],
						[inProgress("QiChallenge3", ""), inProgress("QiChallenge3", "")],
					),
					fixture([], [inProgress("UnknownMod", "")]),
					fixture([null], []),
					fixture([], [incomplete]),
				]) {
					const session = yield* makeHistorySession(document);
					const key =
						readQiOrders(document).rows.find(
							(row) => row.state != null && row.state.length > 0,
						)?.key ?? "QiChallenge3";
					const result = yield* Effect.result(
						session.transact(setQiOrder({ kind: "cancel", key })),
					);
					expect(result._tag).toBe("Failure");
					expect((yield* session.snapshot).document).toEqual(document);
				}
			}),
	);
	it.effect(
		"does not evict duplicate or non-Qi records through a matching known key",
		() =>
			Effect.gen(function* () {
				for (const entries of [
					[offered("QiChallenge3"), offered("QiChallenge3")],
					[
						{ ...offered("QiChallenge3"), orderType: "Town" },
						offered("QiChallenge3"),
					],
				]) {
					const document = fixture(entries);
					const session = yield* makeHistorySession(document);
					const result = yield* Effect.result(
						session.transact(
							setQiOrder({ kind: "accept", key: "QiChallenge4" }),
						),
					);
					expect(result._tag).toBe("Failure");
					expect((yield* session.snapshot).document).toEqual(document);
				}
			}),
	);
	it.effect(
		"does not construct catalog challenges whose objective class is unavailable",
		() =>
			Effect.gen(function* () {
				const document = fixture();
				expect(
					readQiOrders(document).rows.find(
						(row) => row.key === "QiChallenge11",
					),
				).toMatchObject({
					offerAvailable: false,
					acceptAvailable: false,
				});
				const session = yield* makeHistorySession(document);
				const result = yield* Effect.result(
					session.transact(
						setQiOrder({ kind: "accept", key: "QiChallenge11" }),
					),
				);
				expect(result._tag).toBe("Failure");
				expect((yield* session.snapshot).document).toEqual(document);
			}),
	);
	it.effect(
		"rejects malformed requests and invalid dates without creating entries",
		() =>
			Effect.gen(function* () {
				const document = fixture();
				Object.assign(document.SaveGame, { year: 0 });
				const session = yield* makeHistorySession(document);
				for (const request of [
					{ kind: "offer" as const, key: "QiChallenge3", value: true },
					{ kind: "accept" as const, key: "UnknownMod" },
					{ kind: "cancel" as const, key: "QiChallenge3", extra: "bad" },
				]) {
					const result = yield* Effect.result(
						session.transact(setQiOrder(request)),
					);
					expect(result._tag).toBe("Failure");
				}
				expect((yield* session.snapshot).document).toEqual(document);
			}),
	);
});
