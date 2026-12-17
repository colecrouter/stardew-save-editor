import { it } from "@effect/vitest";
import { Deferred, Effect, Exit } from "effect";
import { get } from "svelte/store";
import { expect, vi } from "vitest";

import { setFarmSettings } from "../../src/lib/editor/farm/farm-operations";
import { makeSaveProcessor } from "../../src/lib/editor/files/save-processing.ts";
import {
	SaveCodec,
	SaveCodecLive,
} from "../../src/lib/editor/files/save-service";
import { makeEditorModel } from "../../src/lib/editor/session/editor-model";
import { makeHistorySession } from "../../src/lib/editor/session/history";
import {
	recordAnnotatedOperation,
	withReviewMetadata,
} from "../../src/lib/editor/session/transaction-annotations";
import { TransactionDraft } from "../../src/lib/editor/session/transaction-draft";
import {
	documentFixture,
	editorFixture,
} from "../helpers/fixtures/document.ts";
import { parser } from "../integration/helpers/codec.ts";
import { fullSaveXml } from "../integration/helpers/full-save.ts";

const fullHistoryCopies = (calls: unknown[][]) =>
	calls.filter(
		([value]) =>
			value !== null &&
			typeof value === "object" &&
			"baseline" in value &&
			"document" in value,
	);

it.effect(
	"publishes detached immutable review data without copying full History for the model",
	() =>
		Effect.scoped(
			Effect.gen(function* () {
				const session = yield* makeHistorySession(parser.parse(fullSaveXml));
				const model = yield* makeEditorModel(
					session,
					makeSaveProcessor(yield* SaveCodec),
				);
				const spy = vi.spyOn(globalThis, "structuredClone");
				try {
					const result = yield* Effect.promise(() =>
						model.commands.transact(
							Effect.gen(function* () {
								const draft = yield* TransactionDraft;
								const snapshot = yield* draft.read;
								Object.assign(snapshot.state.document.SaveGame, {
									opaque: { children: ["kept"] },
								});
								yield* draft.replace(snapshot);
								yield* recordAnnotatedOperation(Effect.void).pipe(
									withReviewMetadata({
										label: "Opaque change",
										tags: ["test"],
									}),
								);
							}),
						),
					);
					expect(result).not.toBeNull();
					expect(fullHistoryCopies(spy.mock.calls)).toHaveLength(0);
					const view = get(model.view);
					if (!view) throw new Error("Missing projected view");
					const patch = view.net.find(
						(candidatePatch) => candidatePatch.path === "/SaveGame/opaque",
					);
					if (!patch || patch.op === "remove")
						throw new Error("Missing review payload");
					const payload = patch.value;
					if (payload === null || typeof payload !== "object")
						throw new Error("Missing object payload");
					expect(() =>
						Object.assign(payload, { children: ["UI mutation"] }),
					).toThrow(TypeError);
					// A borrowed-source probe returns only booleans. UI freezing must never
					// freeze or retain the corresponding saved patch/annotation references.
					const isolation = yield* session.forProjection((state) => {
						const saved = state.net.find(
							(candidatePatch) => candidatePatch.path === "/SaveGame/opaque",
						);
						return {
							netShared: Object.is(state.net, view.net),
							payloadShared:
								saved &&
								saved.op !== "remove" &&
								Object.is(saved.value, payload),
							payloadFrozen:
								saved && saved.op !== "remove" && Object.isFrozen(saved.value),
							annotationsShared: Object.is(
								state.entries[0]?.annotations,
								view.entries[0]?.annotations,
							),
						};
					}).snapshot;
					expect(isolation).toEqual({
						netShared: false,
						payloadShared: false,
						payloadFrozen: false,
						annotationsShared: false,
					});
					// The ordinary engine contract is still a mutable detached snapshot.
					const publicState = yield* session.snapshot;
					publicState.document.SaveGame.player.farmName = "Public mutation";
					publicState.entries.length = 0;
					expect(
						(yield* session.snapshot).document.SaveGame.player.farmName,
					).toBe(view.farm.name);
					expect(get(model.view)).toBe(view);
				} finally {
					spy.mockRestore();
				}
			}),
		).pipe(Effect.provide(SaveCodecLive)),
);

it.effect(
	"publishes only successful retry results and preserves the competing revision",
	() =>
		Effect.scoped(
			Effect.gen(function* () {
				const session = yield* makeHistorySession(parser.parse(fullSaveXml));
				const model = yield* makeEditorModel(
					session,
					makeSaveProcessor(yield* SaveCodec),
				);
				const initial = get(model.view)?.farm.name;
				const seen: { revision: number; name: string }[] = [];
				const stop = model.view.subscribe((view) => {
					if (view)
						seen.push({ revision: view.revision, name: view.farm.name });
				});
				try {
					const entered = yield* Deferred.make<void>();
					const release = yield* Deferred.make<void>();
					let attempts = 0;
					const pending = model.commands.transact(
						Effect.gen(function* () {
							attempts++;
							yield* setFarmSettings({ name: "Successful retry" });
							yield* Deferred.succeed(entered, undefined);
							yield* Deferred.await(release);
							return "receipt";
						}),
					);
					yield* Deferred.await(entered);
					// The first attempt has staged a name, but that uncommitted projection
					// must not enter Atom or its cache while another writer wins the revision.
					expect(get(model.view)?.farm.name).toBe(initial);
					yield* session.execute([
						{
							type: "money",
							farmerId: String(
								(yield* session.snapshot).document.SaveGame.player
									.UniqueMultiplayerID,
							),
							value: 99,
						},
					]);
					// Let the independent stream display the competing revision before
					// releasing the retry; later publication may otherwise supersede it.
					yield* Effect.promise(() =>
						expect.poll(() => get(model.view)?.revision).toBe(1),
					);
					yield* Deferred.succeed(release, undefined);
					const result = yield* Effect.promise(() => pending);
					expect(result).not.toBeNull();
					expect(attempts).toBeGreaterThanOrEqual(2);
					expect(seen.map((value) => value.revision)).toEqual([0, 1, 2]);
					expect(seen[1]?.name).toBe(initial);
					expect(seen[2]?.name).toBe("Successful retry");
					expect((yield* session.snapshot).document.SaveGame.player.money).toBe(
						99,
					);
				} finally {
					stop();
				}
			}),
		).pipe(Effect.provide(SaveCodecLive)),
);

it.effect(
	"projects captured results and treats projection defects separately from committed writes",
	() =>
		Effect.gen(function* () {
			const session = yield* makeHistorySession(documentFixture());
			const projected = session.forProjection((state) => ({
				revision: state.revision,
				name: state.document.SaveGame.player.farmName,
			}));
			const receipt = yield* projected.execute([
				{ type: "farm-name", value: "Captured" },
			]);
			yield* session.undo;
			expect(receipt).toEqual({ revision: 1, name: "Captured" });
			expect((yield* projected.snapshot).name).toBe("Farm");
			const broken = session.forProjection(() => {
				throw new Error("Projection defect");
			});
			const failed = yield* Effect.exit(
				broken.execute([{ type: "farm-name", value: "Committed" }]),
			);
			expect(Exit.isFailure(failed)).toBe(true);
			// With no enclosing transaction, delivery failure happens after the command
			// commits. It cannot claim rollback; a fresh snapshot still recovers the save.
			expect((yield* session.snapshot).document.SaveGame.player.farmName).toBe(
				"Committed",
			);
		}),
);

it.effect("reuses location views until their saved inputs change", () =>
	Effect.scoped(
		Effect.gen(function* () {
			const document = editorFixture();
			document.SaveGame.locations = [
				{ $type: "StardewValley.Farm", name: "Farm" },
			];
			const session = yield* makeHistorySession(document);
			const model = yield* makeEditorModel(
				session,
				makeSaveProcessor(yield* SaveCodec),
			);
			const initial = get(model.view)?.locations;
			expect(initial?.[0]?.name).toBe("Farm");
			yield* Effect.promise(() =>
				model.commands.transact(setFarmSettings({ name: "Other name" })),
			);
			expect(get(model.view)?.locations).toBe(initial);

			// Layout changes can affect the projection even with the same locations array.
			yield* Effect.promise(() =>
				model.commands.transact(
					Effect.gen(function* () {
						const draft = yield* TransactionDraft;
						const snapshot = yield* draft.read;
						snapshot.state.document.SaveGame.whichFarm = "5";
						yield* draft.replace(snapshot);
					}),
				),
			);
			expect(get(model.view)?.locations).not.toBe(initial);
			expect(get(model.view)?.locations[0]?.farmMap).toBe("Farm_FourCorners");
		}),
	).pipe(Effect.provide(SaveCodecLive)),
);

it.effect(
	"enriches the current revision when a panel first requests item data",
	() =>
		Effect.scoped(
			Effect.gen(function* () {
				const document = editorFixture();
				document.SaveGame.player.items = [
					{ $type: "StardewValley.Object", name: "Wood", itemId: "388" },
				];
				const session = yield* makeHistorySession(document);
				const model = yield* makeEditorModel(
					session,
					makeSaveProcessor(yield* SaveCodec),
				);
				const before = get(model.view);
				expect(
					model.atomBindings.registry?.get(model.atomBindings.itemMetadata),
				).toBeUndefined();
				expect(before?.backpacks[0]?.slots[0]?.visual).toBeUndefined();

				// Metadata enriches the same committed save without creating an edit.
				yield* Effect.promise(() => model.loadItemMetadata());
				expect(get(model.view)?.backpacks[0]?.slots[0]?.visual).toBeDefined();
				expect(get(model.view)?.revision).toBe(before?.revision);
				expect((yield* session.snapshot).entries).toHaveLength(0);
			}).pipe(Effect.provide(SaveCodecLive)),
		),
);
