import { get } from "svelte/store";
import { describe, expect, it } from "vitest";

import { createDraft } from "../../src/lib/editor/fields/field.ts";
import {
	editorResources,
	formatDateDraft,
} from "../../src/lib/editor/session/editor-model.ts";
import type { HistoryLimits } from "../../src/lib/editor/session/history.ts";
import { stringifySavedData } from "../../src/lib/editor/session/saved-data.ts";
import {
	documentFixture,
	editorFixture,
	malformedFixture,
} from "../helpers/fixtures/document.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";
import { fullSaveXml } from "../integration/helpers/full-save.ts";
import { importTestSave as openApplicationEditor } from "../integration/helpers/import-save.ts";

const openEditor = (bytes: Uint8Array, limits: HistoryLimits = {}) =>
	openApplicationEditor(bytes, limits, {
		includeProofs: true,
		validateExport: false,
	});

const input = () => Promise.resolve(new TextEncoder().encode(fullSaveXml));
const parseBytes = (bytes: Uint8Array) =>
	parser.parse(new TextDecoder().decode(bytes));

// TestSave is a 6.6 MB preservation fixture. Encoding/reparsing it several times
// verifies data integrity rather than latency. The shared runner deadline covers
// this workload under normal CI concurrency.
describe("full-save calendar session", () => {
	it("calendar import/view/export preserves the full document before any edit", async () => {
		const bytes = await input();
		const opened = await openEditor(bytes);
		try {
			expect(get(opened.model.view)?.net).toEqual([]);
			expect(parseBytes(await opened.model.export())).toEqual(
				parseBytes(bytes),
			);
			expect(get(opened.model.view)?.entries).toEqual([]);
		} finally {
			await opened.close();
		}
		expect(editorResources()).toEqual({ models: 0, registries: 0, streams: 0 });
	});

	it("date drafts survive external changes and undo until an explicit reload", async () => {
		const opened = await openEditor(await input());
		const draft = createDraft(opened.model.dateField);
		const stop = draft.subscribe(() => {});
		try {
			const before = await opened.model.snapshot();
			draft.input(
				formatDateDraft({
					year: 3,
					season: malformedFixture<never>("spring"),
					day: 8,
				}),
			);
			expect((await opened.model.snapshot()).document).toEqual(before.document);
			await opened.model.execute([
				{ type: "calendar-date", change: { day: 9 } },
			]);
			expect(get(draft).conflict).toBe(true);
			await draft.submit();
			expect(get(opened.model.view)?.calendar.date.day).toBe(9);
			await opened.model.undo();
			expect(get(draft).dirty).toBe(true);
			expect(get(draft).conflict).toBe(true);
			draft.reload();
			draft.input(
				formatDateDraft({
					year: 3,
					season: malformedFixture<never>("spring"),
					day: 8,
				}),
			);
			await draft.submit();
			expect(get(draft).dirty).toBe(false);
			expect(get(opened.model.view)?.calendar.date).toEqual({
				year: 3,
				season: "spring",
				day: 8,
			});
		} finally {
			stop();
			await opened.close();
		}
	});

	it("an invalid or failed compound edit preserves document, domain state, redo and draft text", async () => {
		const opened = await openEditor(await input());
		const draft = createDraft(opened.model.dateField);
		const stop = draft.subscribe(() => {});
		try {
			await opened.model.execute([
				{ type: "calendar-date", change: { day: 8 } },
			]);
			await opened.model.undo();
			const before = await opened.model.snapshot();
			draft.input(stringifySavedData({ year: "", season: "spring", day: "8" }));
			await draft.submit();
			expect(get(draft).dirty).toBe(true);
			expect(get(draft).error).not.toBe("");
			await expect(
				opened.model.execute([
					{ type: "calendar-date", change: { day: 8 } },
					{ type: "calendar-weather", day: "today", value: "not-allowed" },
				]),
			).rejects.toThrow("Weather is not allowed on this date");
			expect(await opened.model.snapshot()).toEqual(before);
		} finally {
			stop();
			await opened.close();
		}
	});

	it("export queues behind commits and stale concurrent drafts cannot overwrite them", async () => {
		const opened = await openEditor(await input());
		try {
			const edit = opened.model.execute([
				{ type: "calendar-date", change: { year: 5, day: 8 } },
			]);
			const exported = opened.model.export();
			await edit;
			expect(parseBytes(await exported).SaveGame.year).toBe(5);
			const revision = get(opened.model.view)?.revision;
			const results = await Promise.allSettled([
				opened.model.execute(
					[{ type: "calendar-date", change: { day: 9 } }],
					revision,
				),
				opened.model.execute(
					[{ type: "calendar-date", change: { day: 10 } }],
					revision,
				),
			]);
			expect(results.map((result) => result.status)).toEqual([
				"fulfilled",
				"rejected",
			]);
			expect(get(opened.model.view)?.calendar.date.day).toBe(9);
		} finally {
			await opened.close();
		}
	});

	it("compact reorder history remains inspectable after exported changes return to baseline", async () => {
		const opened = await openEditor(await input());
		try {
			const view = get(opened.model.view);
			if (!view) throw new Error("Missing editor view");
			const reverse = {
				type: "reorder",
				ownerId: view.farmerId,
				order: Array.from(
					{ length: view.backpackSize },
					(_, i) => view.backpackSize - i - 1,
				),
			} as const;
			await opened.model.execute([reverse]);
			expect(get(opened.model.view)?.net.length).toBeGreaterThan(0);
			await opened.model.execute([reverse]);
			expect(get(opened.model.view)?.net).toEqual([]);
			expect(get(opened.model.view)?.entries).toHaveLength(2);
			expect(
				get(opened.model.view)?.entries.every((entry) => entry.compact),
			).toBe(true);
		} finally {
			await opened.close();
		}
	});

	it("net review survives history eviction and a remounted Atom consumer reads current values", async () => {
		const opened = await openEditor(await input(), { entries: 1 });
		try {
			const stop = opened.model.view.subscribe(() => {});
			stop();
			await opened.model.execute([
				{ type: "calendar-date", change: { year: 4, day: 8 } },
			]);
			await opened.model.execute([
				{ type: "calendar-date", change: { day: 9 } },
			]);
			// execute publishes before resolving. A remounted consumer must see
			// that committed view immediately, without waiting for the observer.
			expect(get(opened.model.view)?.calendar.date).toEqual({
				year: 4,
				season: "spring",
				day: 9,
			});
			expect(get(opened.model.view)?.dropped).toBe(1);
			expect(
				get(opened.model.view)?.net.some(
					(patch) => patch.path === "/SaveGame/year",
				),
			).toBe(true);
			await opened.model.undo();
			expect(get(opened.model.view)?.calendar.date.year).toBe(4);
		} finally {
			await opened.close();
		}
	});

	it("failed construction and repeated session closure release registries/streams and reject retained handles", async () => {
		const malformed = documentFixture();
		Object.assign(malformed.SaveGame, { gameVersion: "1.6.15" });
		await expect(
			openEditor(new TextEncoder().encode(exportDocument(malformed))),
		).rejects.toThrow(/calendar date/);
		expect(editorResources()).toEqual({ models: 0, registries: 0, streams: 0 });
		// Repeated acquisition/closure needs the real codec and registry lifecycle,
		// but unrelated world records only make leak detection more expensive.
		const valid = editorFixture();
		valid.SaveGame.player.stats = { Values: [] };
		const bytes = new TextEncoder().encode(exportDocument(valid));
		for (let i = 0; i < 4; i++) {
			const opened = await openEditor(bytes);
			const stop = opened.model.view.subscribe(() => {});
			await opened.model.execute([
				{ type: "calendar-date", change: { day: 8 } },
			]);
			stop();
			await opened.close();
			await opened.close();
			expect(get(opened.model.view)).toBeUndefined();
			expect(get(opened.model.pending)).toBe(0);
			await expect(opened.model.export()).rejects.toThrow(/closed/);
			await expect(opened.model.loadProgress(0)).rejects.toThrow(/closed/);
			expect(editorResources()).toEqual({
				models: 0,
				registries: 0,
				streams: 0,
			});
		}
	});
});
