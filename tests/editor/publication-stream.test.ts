import { it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { get } from "svelte/store";
import { expect, vi } from "vitest";

import { setFarmSettings } from "../../src/lib/editor/farm/farm-operations";
import { makeSaveProcessor } from "../../src/lib/editor/files/save-processing.ts";
import {
	SaveCodec,
	SaveCodecLive,
} from "../../src/lib/editor/files/save-service";
import { makeEditorModel } from "../../src/lib/editor/session/editor-model";
import {
	type HistoryState,
	makeHistorySession,
} from "../../src/lib/editor/session/history";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { parser } from "../integration/helpers/codec.ts";
import { fullSaveXml } from "../integration/helpers/full-save.ts";

it.effect(
	"skips acknowledged snapshots before cloning while ordinary subscribers retain detached changes",
	() =>
		Effect.gen(function* () {
			const session = yield* makeHistorySession(documentFixture());
			let acknowledged = 0;
			const filtered: HistoryState[] = [];
			const ordinary: HistoryState[] = [];
			yield* Effect.forkScoped(
				Stream.runForEach(
					session.changesAfter(() => acknowledged),
					(state) =>
						Effect.sync(() => {
							filtered.push(state);
						}),
				),
			);
			yield* Effect.forkScoped(
				Stream.runForEach(session.changes, (state) =>
					Effect.sync(() => {
						ordinary.push(state);
					}),
				),
			);
			yield* Effect.yieldNow;
			expect(filtered).toHaveLength(0);
			expect(ordinary).toHaveLength(1);
			const spy = vi.spyOn(globalThis, "structuredClone");
			try {
				// Advancing the consumer cursor represents direct command publication. Only
				// the unfiltered subscription should copy this revision after the command does.
				const next = yield* session.execute([
					{ type: "farm-name", value: "Acknowledged" },
				]);
				acknowledged = next.revision;
				yield* Effect.yieldNow;
				expect(filtered).toHaveLength(0);
				// The command and ordinary stream each need one copy. The acknowledged
				// stream must not create a third full History snapshot.
				expect(
					spy.mock.calls.filter(
						([value]) =>
							value !== null &&
							typeof value === "object" &&
							"baseline" in value &&
							"document" in value,
					),
				).toHaveLength(2);
				expect(ordinary.at(-1)?.revision).toBe(next.revision);
				const delivered = ordinary.at(-1);
				if (!delivered) throw new Error("No delivered snapshot");
				delivered.document.SaveGame.player.farmName = "Stream mutation";
				delivered.entries.length = 0;
				expect(
					(yield* session.snapshot).document.SaveGame.player.farmName,
				).toBe("Acknowledged");
				// An unseen engine revision must still reach both streams as distinct copies.
				yield* session.execute([{ type: "farm-name", value: "External" }]);
				yield* Effect.yieldNow;
				expect(filtered).toHaveLength(1);
				expect(filtered[0]).not.toBe(ordinary.at(-1));
				const observed = filtered[0];
				if (!observed) throw new Error("No unseen revision delivered");
				observed.document.SaveGame.player.farmName = "Other stream mutation";
				expect(
					(yield* session.snapshot).document.SaveGame.player.farmName,
				).toBe("External");
				// Establish a real active gesture before checking metadata-only blur.
				yield* session.transact(
					setFarmSettings({ name: "Grouped" }),
					undefined,
					"focus",
				);
				yield* Effect.yieldNow;
				// Blur closes private metadata and must not copy an unchanged revision.
				spy.mockClear();
				yield* session.endEdit("focus");
				yield* Effect.yieldNow;
				expect(spy).not.toHaveBeenCalled();
			} finally {
				spy.mockRestore();
			}
		}),
);

it.effect(
	"keeps separate model cursors and publishes lower-level writes without dropping queued edits",
	() =>
		Effect.scoped(
			Effect.gen(function* () {
				const session = yield* makeHistorySession(parser.parse(fullSaveXml));
				const codec = yield* SaveCodec;
				const first = yield* makeEditorModel(session, makeSaveProcessor(codec));
				const second = yield* makeEditorModel(
					session,
					makeSaveProcessor(codec),
				);
				const seen: number[] = [];
				const stop = first.view.subscribe((value) => {
					if (value) seen.push(value.revision);
				});
				try {
					yield* Effect.promise(async () => {
						const gesture = first.edits.begin("farm-name");
						await Promise.all(
							["One", "Two", "Three"].map((name) =>
								first.commands.edit(setFarmSettings({ name }), gesture),
							),
						);
						await first.edits.end(gesture);
						await expect.poll(() => get(second.view)?.farm.name).toBe("Three");
						expect(seen).toEqual([0, 1, 2, 3]);
					});
					// Mutations outside either model's command queue still have to be observed.
					yield* session.execute([{ type: "farm-name", value: "Lower level" }]);
					yield* Effect.promise(() =>
						expect
							.poll(() => [
								get(first.view)?.farm.name,
								get(second.view)?.farm.name,
							])
							.toEqual(["Lower level", "Lower level"]),
					);
					yield* session.undo;
					yield* Effect.promise(() =>
						expect.poll(() => get(first.view)?.farm.name).toBe("Three"),
					);
					yield* session.redo;
					yield* Effect.promise(() =>
						expect.poll(() => get(second.view)?.farm.name).toBe("Lower level"),
					);
				} finally {
					stop();
				}
			}),
		).pipe(Effect.provide(SaveCodecLive)),
);

it.effect(
	"reports a terminal observer defect once instead of silently abandoning the view",
	() =>
		Effect.gen(function* () {
			const log = vi.spyOn(console, "error").mockImplementation(() => {});
			try {
				yield* Effect.scoped(
					Effect.gen(function* () {
						const session = yield* makeHistorySession(
							parser.parse(fullSaveXml),
						);
						const model = yield* makeEditorModel(
							session,
							makeSaveProcessor(yield* SaveCodec),
						);
						const registry = model.atomBindings.registry;
						const set = registry.set.bind(registry);
						// Only the observer publishes this lower-level write. Fail its next Atom
						// update while leaving the independent notice atom able to report it.
						const publication = vi
							.spyOn(registry, "set")
							.mockImplementation((atom, value) => {
								if (atom === model.atomBindings.view)
									throw new TypeError("observer publication bug");
								return set(atom, value);
							});
						try {
							yield* session.execute([
								{ type: "farm-name", value: "Lower level" },
							]);
							yield* Effect.promise(() =>
								expect
									.poll(() => registry.get(model.atomBindings.notice)?.message)
									.toBe(
										"The save view couldn’t be refreshed. Please reopen the save.",
									),
							);
							expect(log).toHaveBeenCalledOnce();
						} finally {
							publication.mockRestore();
						}
					}),
				).pipe(Effect.provide(SaveCodecLive));
				// Scope interruption/teardown is ordinary ownership, never a second defect.
				expect(log).toHaveBeenCalledOnce();
			} finally {
				log.mockRestore();
			}
		}),
);
