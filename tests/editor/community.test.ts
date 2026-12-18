import { it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { expect } from "vitest";

import {
	inspectCommunity,
	progressId,
	readCommunity,
	submissionFlags,
} from "../../src/lib/editor/community/community-data";
import { setCommunityProgress } from "../../src/lib/editor/community/community-operations";
import { communityRooms } from "../../src/lib/editor/community/communityCenterData";
import { setRecipe } from "../../src/lib/editor/progress/recipe-operations.ts";
import { makeHistorySession } from "../../src/lib/editor/session/history";
import { record } from "../../src/lib/editor/session/plain-data";
import { stringifySavedData } from "../../src/lib/editor/session/saved-data.ts";
import { TransactionDraft } from "../../src/lib/editor/session/transaction-draft";
import { communityCenterFixture } from "../helpers/fixtures/community-center.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";
import { fullSaveFixture } from "../integration/helpers/full-save.ts";

const required = <T>(value: T | undefined): T => {
	if (value === undefined) throw new Error("Missing fixture value");
	return value;
};
const fixture = () => fullSaveFixture();

it("projects every saved bundle without import writes and retains string IDs/tails", () => {
	const document = fixture(),
		before = structuredClone(document),
		view = readCommunity(document);
	expect(view.supported).toBe(true);
	expect(view.rooms).toHaveLength(7);
	expect(view.bundles.length).toBeGreaterThan(20);
	expect(view.bundles.every((row) => row.supported)).toBe(true);
	// The shipped bundle uses a string reward ID rather than an integer.
	expect(
		view.bundles.find(({ name }) => name === "River Fish")?.reward,
	).toEqual({
		type: "O",
		itemId: "DeluxeBait",
		quantity: 30,
	});
	expect(document).toEqual(before);
});
it.effect(
	"completes a room with rewards and mail once, preserves unrelated imports, and round-trips Undo/Redo/XML",
	() =>
		Effect.gen(function* () {
			const document = communityCenterFixture();
			const definition = required(
				inspectCommunity(document).definitions.entries.find((row) =>
					stringifySavedData(row).includes("Crafts Room/13"),
				),
			);
			if (!record(definition)) throw new Error("Missing definition record");
			Object.assign(definition, { customModData: { opaque: "007" } });
			const session = yield* makeHistorySession(document),
				before = yield* session.snapshot;
			const room = readCommunity(document).bundles.filter(
				(row) => row.room === 1,
			);
			yield* session.transact(
				Effect.gen(function* () {
					for (const bundle of room)
						yield* setCommunityProgress({
							type: "bundle",
							bundleKey: bundle.key,
							value: true,
						});
				}),
			);
			const after = yield* session.snapshot,
				view = readCommunity(after.document);
			expect(view.rooms.find((row) => row.id === 1)).toMatchObject({
				completed: true,
				restored: true,
			});
			expect(
				view.bundles
					.filter((row) => row.room === 1)
					.every((row) => row.rewardAvailable),
			).toBe(true);
			// Vitest types asymmetric matchers as any. Keep expected matcher values
			// unknown so they cannot weaken the surrounding saved-data assertions.
			expect(after.document.SaveGame.player).toMatchObject({
				mailReceived: expect.arrayContaining(["ccCraftsRoom"]) as unknown,
			});
			expect(inspectCommunity(after.document).definitions.entries).toEqual(
				inspectCommunity(before.document).definitions.entries,
			);
			expect(
				readCommunity(parser.parse(exportDocument(after.document))).rooms.find(
					(row) => row.id === 1,
				)?.completed,
			).toBe(true);
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(before.document);
			yield* session.redo;
			expect((yield* session.snapshot).document).toEqual(after.document);
			const count = after.entries.length;
			yield* session.transact(
				setCommunityProgress({
					type: "bundle",
					bundleKey: required(room[0]).key,
					value: true,
				}),
			);
			expect((yield* session.snapshot).entries).toHaveLength(count);
		}),
);
// Completing every original bundle exercises repeated progression edits against
// a full save. The shared runner deadline accounts for this integration workload
// as well as the smaller Community tests.
it.effect(
	"completes the original six rooms without completing theater, and retains door access while Missing progresses",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			const center = required(inspectCommunity(document).center);
			// Reproduce a saved flag the game cannot safely claim. A neighboring
			// modded entry makes unrelated reward loss visible.
			center.bundleRewards = [
				...(center.bundleRewards ?? []).filter(({ key }) => key !== 36),
				{ key: 36, value: true },
				{ key: 10000, value: true },
			];
			const session = yield* makeHistorySession(document);
			const before = (yield* session.snapshot).document;
			const initial = readCommunity(before);
			expect(
				inspectCommunity(before).rewards.entries.find(({ key }) => key === 36)
					?.value,
			).toBe(true);
			yield* session.transact(
				Effect.gen(function* () {
					for (const bundle of initial.bundles.filter((row) => row.room !== 6))
						yield* setCommunityProgress({
							type: "bundle",
							bundleKey: bundle.key,
							value: true,
						});
				}),
			);
			const complete = yield* session.snapshot;
			// An explicit community edit clears the unsafe reward without
			// clearing the neighboring modded reward.
			const rewards = inspectCommunity(complete.document).rewards.entries;
			expect(rewards.find(({ key }) => key === 36)?.value).toBe(false);
			expect(rewards.find(({ key }) => key === 10000)?.value).toBe(true);
			expect(complete.document.SaveGame.player).toMatchObject({
				mailReceived: expect.arrayContaining([
					"ccIsComplete",
					"seenJunimoNote",
					"abandonedJojaMartAccessible",
				]) as unknown,
			});
			expect(readCommunity(complete.document).theater).toBe(false);
			const missing = required(
					readCommunity(complete.document).bundles.find(
						(row) => row.room === 6,
					),
				),
				requirement = required(missing.requirements[0]);
			yield* session.transact(
				setCommunityProgress({
					type: "donation",
					bundleKey: missing.key,
					index: requirement.index,
					itemId: requirement.itemId,
					quantity: requirement.quantity,
					quality: requirement.quality,
					value: !requirement.submitted,
				}),
			);
			expect((yield* session.snapshot).document.SaveGame.player).toMatchObject({
				mailReceived: expect.arrayContaining([
					"ccIsComplete",
					"abandonedJojaMartAccessible",
				]) as unknown,
			});
		}),
);
it.effect(
	"keeps bought Joja projects and does not buy the theater when the fifth project completes",
	() =>
		Effect.gen(function* () {
			const document = fixture();
			Object.assign(document.SaveGame.player, {
				mailReceived: ["JojaMember", "ccVault", "jojaVault"],
			});
			const session = yield* makeHistorySession(document);
			const other = required(
				readCommunity(document).bundles.find((row) => row.room === 1),
			);
			yield* session.transact(
				setCommunityProgress({
					type: "bundle",
					bundleKey: other.key,
					value: true,
				}),
			);
			expect((yield* session.snapshot).document.SaveGame.player).toMatchObject({
				mailReceived: expect.arrayContaining([
					"ccVault",
					"jojaVault",
				]) as unknown,
			});
			yield* session.transact(
				Effect.gen(function* () {
					for (const room of communityRooms.filter((row) => "project" in row))
						yield* setCommunityProgress({
							type: "project",
							room: room.id,
							value: true,
						});
				}),
			);
			const projects = yield* session.snapshot;
			expect(readCommunity(projects.document).theater).toBe(false);
			expect(projects.document.SaveGame.player).toMatchObject({
				mailReceived: expect.arrayContaining(["ccIsComplete"]) as unknown,
			});
			yield* session.transact(
				setCommunityProgress({ type: "theater", value: true }),
			);
			const theater = yield* session.snapshot;
			expect(readCommunity(theater.document).theater).toBe(true);
			const reward = inspectCommunity(theater.document).rewards.entries.find(
				(row) => progressId(row) === 36,
			);
			expect(stringifySavedData(reward)).not.toContain('"boolean":true');
			yield* session.undo;
			expect((yield* session.snapshot).document).toEqual(projects.document);
		}),
);
it.effect(
	"rejects stale requirement identities and late nil mail without partial writes",
	() =>
		Effect.gen(function* () {
			const document = communityCenterFixture(),
				bundle = required(
					readCommunity(document).bundles.find((row) => row.id === 13),
				),
				item = required(bundle.requirements[0]);
			const session = yield* makeHistorySession(document),
				before = yield* session.snapshot;
			expect(
				Result.isFailure(
					yield* Effect.result(
						session.transact(
							setCommunityProgress({
								type: "donation",
								bundleKey: bundle.key,
								index: item.index,
								itemId: "different",
								quantity: item.quantity,
								quality: item.quality,
								value: true,
							}),
						),
					),
				),
			).toBe(true);
			expect(yield* session.snapshot).toEqual(before);
			const broken = communityCenterFixture();
			// Nil slots can survive typed decoding and must still block mail edits.
			broken.SaveGame.player.mailReceived = [null];
			const invalid = yield* makeHistorySession(broken),
				original = yield* invalid.snapshot;
			expect(
				Result.isFailure(
					yield* Effect.result(
						invalid.transact(
							Effect.gen(function* () {
								for (const row of readCommunity(broken).bundles.filter(
									(candidateRow) => candidateRow.room === 1,
								))
									yield* setCommunityProgress({
										type: "bundle",
										bundleKey: row.key,
										value: true,
									});
							}),
						),
					),
				),
			).toBe(true);
			expect(yield* invalid.snapshot).toEqual(original);
		}),
);
it.effect(
	"does not create or normalize progression on unrelated raw edits, and preserves reserved progress flags",
	() =>
		Effect.gen(function* () {
			const document = communityCenterFixture();
			const spring = required(
				inspectCommunity(document).progress.entries.find(
					(row) => progressId(row) === 13,
				),
			);
			required(submissionFlags(spring)).push(true, false);
			const session = yield* makeHistorySession(document);
			yield* session.transact(
				setCommunityProgress({
					type: "bundle",
					bundleKey: "Crafts Room/13",
					value: true,
				}),
			);
			const after = yield* session.snapshot;
			expect(
				required(
					submissionFlags(
						required(
							inspectCommunity(after.document).progress.entries.find(
								(row) => progressId(row) === 13,
							),
						),
					),
				).slice(-2),
			).toEqual([true, false]);
			const beforeRaw = yield* session.snapshot;
			yield* session.transact(
				Effect.gen(function* () {
					const draft = yield* TransactionDraft,
						snapshot = yield* draft.read;
					snapshot.state.document.SaveGame.player.money += 1;
					yield* draft.replace(snapshot);
				}),
			);
			expect(
				inspectCommunity((yield* session.snapshot).document).center,
			).toEqual(inspectCommunity(beforeRaw.document).center);
		}),
);

it.effect.each([
	"BAD 388 1",
	"O 388 2147483648",
	"O 495  30",
	"O 495 \u00a030",
	"O\t495 30",
	" O 495 30",
	"O  1",
])("never makes unsafe reward %s claimable", (reward) =>
	Effect.gen(function* () {
		const document = communityCenterFixture(),
			data = inspectCommunity(document);
		const entry = data.definitions.entries.find(
			(row) => record(row) && row.key === "Crafts Room/13",
		);
		if (!record(entry) || typeof entry.value !== "string")
			throw new Error("Missing Spring bundle definition");
		const parts = entry.value.split("/");
		parts[1] = reward;
		entry.value = parts.join("/");
		const session = yield* makeHistorySession(document),
			before = yield* session.snapshot;
		expect(
			readCommunity(document).bundles.find((row) => row.id === 13)
				?.rewardSupported,
		).toBe(false);
		expect(
			Result.isFailure(
				yield* Effect.result(
					session.transact(
						setCommunityProgress({
							type: "bundle",
							bundleKey: "Crafts Room/13",
							value: true,
						}),
					),
				),
			),
		).toBe(true);
		expect(yield* session.snapshot).toEqual(before);
	}),
);
it.effect(
	"keeps unclaimed cabin placeholders byte-equivalent through membership and project completion",
	() =>
		Effect.gen(function* () {
			const document = communityCenterFixture(),
				ghost = structuredClone(document.SaveGame.player);
			Object.assign(ghost, {
				name: "",
				UniqueMultiplayerID: 0n,
				mailReceived: { unknown: "retain" },
				previousActiveDialogueEvents: { opaque: true },
			});
			document.SaveGame.farmhands = [ghost];
			const session = yield* makeHistorySession(document);
			yield* session.transact(
				setCommunityProgress({ type: "membership", value: true }),
			);
			yield* session.transact(
				setCommunityProgress({ type: "project", room: 1, value: true }),
			);
			const after = yield* session.snapshot;
			expect(after.document.SaveGame.farmhands).toEqual([ghost]);
		}),
);
it("uses internal names without a localized tail and distinguishes category requirements from Vault gold", () => {
	const document = communityCenterFixture([
			["Vault", 23, "2,500g/O 220 3/-1 2500 2500/4", 3],
		]),
		data = inspectCommunity(document);
	const entry = data.definitions.entries.find(
		(row) => record(row) && row.key === "Crafts Room/13",
	);
	if (!record(entry) || typeof entry.value !== "string")
		throw new Error("Missing Spring bundle definition");
	entry.value = "Remixed Eggs/O 388 1/-5 1 0 18 1 0 20 1 0 22 1 0/0/4";
	const view = readCommunity(document),
		bundle = required(view.bundles.find((row) => row.id === 13));
	expect(bundle.name).toBe("Remixed Eggs");
	expect(bundle.requirements[0]).toMatchObject({
		itemId: "-5",
		currency: false,
	});
	const vault = required(view.bundles.find((row) => row.id === 23));
	expect(vault.requirements.length).toBeGreaterThan(0);
	expect(vault.requirements.every((item) => item.currency)).toBe(true);
});

it.each([
	{ appearance: "0/4", color: 0 },
	{ appearance: "6/4", color: 6 },
	{ appearance: "7/4", color: undefined },
	{ appearance: "0/4/LooseSprites\\BundleSprites:9", color: 0 },
	{ appearance: "6/4/LooseSprites\\BundleSprites:3", color: 6 },
	{ appearance: "0/4/Mods/CustomSeal:2", color: 0 },
])(
	"does not treat optional seal appearance $appearance as editable progress",
	({ appearance, color }) => {
		const document = communityCenterFixture();
		const entry = inspectCommunity(document).definitions.entries.find(
			(row) => record(row) && row.key === "Crafts Room/13",
		);
		if (!record(entry) || typeof entry.value !== "string")
			throw new Error("Missing Spring bundle definition");
		entry.value = `Spring Foraging/O 495 30/16 1 0 18 1 0 20 1 0 22 1 0/${appearance}`;
		const before = structuredClone(document);
		const bundle = required(
			readCommunity(document).bundles.find((row) => row.id === 13),
		);
		// Detail-page illustration overrides must not suppress the normal seal;
		// only unknown seal colours fall back, and neither affects editable progress.
		expect(bundle.supported).toBe(true);
		expect(bundle.color).toBe(color);
		expect(document).toEqual(before);
	},
);

// Torch is restored on load. Wicked Statue has two item IDs with the same
// internal name, so checking a recipe output ID would miss the alternate one.
it.effect.each([
	["Crafts Room/13", "BL 93 1"],
	["Crafts Room/13", "BBL 84 1"],
	["CraftsRoom/13", "O 495 30"],
] as const)(
	"completes a room without activating unsafe reward for %s (%s)",
	([key, reward]) =>
		Effect.gen(function* () {
			const document = communityCenterFixture();
			const entry = required(document.SaveGame.bundleData?.[0]);
			entry.key = key;
			entry.value = `Spring Foraging/${reward}/16 1 0/0`;
			const session = yield* makeHistorySession(document);
			yield* session.transact(
				setCommunityProgress({ type: "room", room: 1, value: true }),
			);
			// Other bundles in this room continue to grant their ordinary rewards.
			const saved = parser.parse(
				exportDocument((yield* session.snapshot).document),
			);
			const bundles = readCommunity(saved).bundles;
			expect(bundles.find((row) => row.id === 13)).toMatchObject({
				completed: true,
				rewardAvailable: false,
			});
			expect(bundles.find((row) => row.id === 14)?.rewardAvailable).toBe(true);
			const enable = setCommunityProgress({
				type: "reward",
				bundleKey: entry.key,
				value: true,
			});
			expect(
				Result.isFailure(yield* Effect.result(session.transact(enable))),
			).toBe(true);
		}),
);

it.effect.each([
	["Crafts Room/+13", "BBL 62 +1"],
	["CraftsRoom/13", "BBL 62 1 extra"],
] as const)(
	"guards learning until the pending reward for %s (%s) is collected",
	([key, reward]) =>
		Effect.gen(function* () {
			const document = communityCenterFixture();
			const entry = required(document.SaveGame.bundleData?.[0]);
			// Start from an imported reward. The editor never creates pending blueprints.
			entry.key = key;
			entry.value = `Spring Foraging/${reward}/16 1 0/0`;
			required(inspectCommunity(document).rewards.entries[0]).value = true;
			document.SaveGame.player.craftingRecipes = [];
			const session = yield* makeHistorySession(document);
			const learn = setRecipe({
				kind: "known",
				farmerId: "1",
				recipeKind: "crafting",
				name: "Garden Pot",
				value: true,
			});
			expect(
				Result.isFailure(yield* Effect.result(session.transact(learn))),
			).toBe(true);
			yield* session.transact(
				setCommunityProgress({
					type: "reward",
					bundleKey: entry.key,
					value: false,
				}),
			);
			yield* session.transact(learn);
			expect(
				(yield* session.snapshot).document.SaveGame.player.craftingRecipes,
			).toEqual([{ key: "Garden Pot", value: 0 }]);
		}),
);

it.effect(
	"clears a malformed reward with missing donations only when its flag is unique",
	() =>
		Effect.gen(function* () {
			const document = communityCenterFixture();
			const data = inspectCommunity(document);
			const entry = required(data.definitions.entries[0]);
			entry.value = "Spring Foraging/O 495  30/16 1 0/0";
			data.progress.entries.splice(0, 1);
			const flag = required(data.rewards.entries[0]);
			flag.value = true;
			const clear = setCommunityProgress({
				type: "reward",
				bundleKey: entry.key,
				value: false,
			});
			const session = yield* makeHistorySession(structuredClone(document));
			yield* session.transact(clear);
			expect(
				inspectCommunity((yield* session.snapshot).document).rewards.entries[0]
					?.value,
			).toBe(false);
			// An ambiguous flag must never authorize a first-match write.
			data.rewards.entries.push({ ...flag });
			const ambiguous = yield* makeHistorySession(document);
			expect(
				Result.isFailure(yield* Effect.result(ambiguous.transact(clear))),
			).toBe(true);
		}),
);
