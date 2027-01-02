import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { Effect, Layer } from "effect";
import { flushSync } from "svelte";
import { expect, it, vi } from "vitest";

import {
	type ImportedSave,
	makeSaveProcessor,
	SaveProcessor,
} from "../../src/lib/editor/files/save-processing.ts";
import {
	SaveCodec,
	SaveCodecLive,
	SaveReadError,
} from "../../src/lib/editor/files/save-service.ts";
import { editorResources } from "../../src/lib/editor/session/editor-model.ts";
import EditorApp from "../../src/lib/editor/workspace/EditorApp.svelte";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { exportDocument } from "../integration/helpers/codec.ts";

// Cancellation can happen while the processing layer itself is still being
// acquired, before import() exists. Release acquired resources and permit retry.
it("cancels processing-layer acquisition and opens a fresh session on retry", async () => {
	let attempts = 0;
	const released = vi.fn<() => void>();
	const acquiring = vi.fn<() => void>();
	const processingLayer = Layer.effect(SaveProcessor)(
		Effect.gen(function* () {
			const attempt = yield* Effect.acquireRelease(
				Effect.sync(() => {
					acquiring();
					return ++attempts;
				}),
				() => Effect.sync(released),
			);
			if (attempt === 1) return yield* Effect.never;
			return makeSaveProcessor(yield* SaveCodec);
		}),
	).pipe(Layer.provide(SaveCodecLive));
	const page = render(EditorApp, { processingLayer });
	try {
		const input = requireInstance(
			page.getByLabelText("Save file"),
			HTMLInputElement,
		);
		// Layer acquisition/retry owns a real codec, but needs no populated world.
		const file = new File([exportDocument(editorFixture())], "Farm_123");
		await fireEvent.change(input, { target: { files: [file] } });
		await waitFor(() => expect(acquiring).toHaveBeenCalledOnce());
		expect(page.getByText("Opening save…")).toBeTruthy();
		expect(input.disabled).toBe(true);
		await fireEvent.click(page.getByRole("button", { name: "Cancel import" }));
		await waitFor(() => expect(released).toHaveBeenCalledOnce());
		expect(input.disabled).toBe(false);
		expect(page.queryByRole("alert")).toBeNull();
		await fireEvent.change(input, { target: { files: [file] } });
		await page.findByRole("button", { name: "Export save" });
		expect(acquiring).toHaveBeenCalledTimes(2);
		expect(released).toHaveBeenCalledOnce();
	} finally {
		page.unmount();
		await waitFor(() => expect(released).toHaveBeenCalledTimes(attempts));
	}
});

// The worker belongs to the pending import, before an editor exists. Cancel must
// release that scope immediately, without waiting for an uncancelable promise.
it("announces reading and processing, disables duplicate imports and cancels pending work", async () => {
	const decoded = Promise.withResolvers<ImportedSave>();
	const importing = vi.fn<() => Effect.Effect<ImportedSave>>(() =>
		Effect.promise(() => decoded.promise),
	);
	const released = vi.fn<() => void>();
	const processingLayer = Layer.effect(SaveProcessor)(
		Effect.acquireRelease(
			Effect.succeed(
				SaveProcessor.of({ import: importing, export: () => Effect.never }),
			),
			() => Effect.sync(released),
		),
	);
	const file = new File(["pending import"], "Farm_123");
	const page = render(EditorApp, { processingLayer });
	try {
		const input = requireInstance(
			page.getByLabelText("Save file"),
			HTMLInputElement,
		);
		// Read the synchronous Reading state before the editor's next tick
		// hands the file to the processor. The fireEvent wrapper waits a tick.
		const selection = new DataTransfer();
		selection.items.add(file);
		input.files = selection.files;
		flushSync(() =>
			input.dispatchEvent(new Event("change", { bubbles: true })),
		);
		expect(page.getByText("Reading save…")).toBeTruthy();
		expect(input.disabled).toBe(true);
		expect(
			page.container.querySelector(".file-picker")?.getAttribute("aria-busy"),
		).toBe("true");
		await waitFor(() => {
			expect(importing).toHaveBeenCalledOnce();
			expect(page.getByText("Opening save…")).toBeTruthy();
		});
		await fireEvent.click(page.getByRole("button", { name: "Cancel import" }));
		// Releasing the processor and publishing the enabled input can occur
		// on different ticks. Observe both before delivering the late response.
		await waitFor(() => {
			expect(released).toHaveBeenCalledOnce();
			expect(input.disabled).toBe(false);
			expect(page.queryByText("Opening save…")).toBeNull();
		});
		// A delayed transport response cannot revive the canceled file.
		decoded.resolve({
			document: editorFixture(),
			validation: { valid: true, errors: [], warnings: [] },
		});
		await decoded.promise;
		expect(page.queryByRole("button", { name: "Export save" })).toBeNull();
		expect(editorResources()).toEqual({ models: 0, registries: 0, streams: 0 });
	} finally {
		page.unmount();
		decoded.resolve({
			document: editorFixture(),
			validation: { valid: true, errors: [], warnings: [] },
		});
	}
});

it("clears busy feedback and releases the worker after a typed import failure", async () => {
	const released = vi.fn<() => void>();
	const processingLayer = Layer.effect(SaveProcessor)(
		Effect.acquireRelease(
			Effect.succeed(
				SaveProcessor.of({
					import: () =>
						Effect.fail(new SaveReadError({ stage: "xml", cause: undefined })),
					export: () => Effect.never,
				}),
			),
			() => Effect.sync(released),
		),
	);
	const page = render(EditorApp, { processingLayer });
	try {
		const input = requireInstance(
			page.getByLabelText("Save file"),
			HTMLInputElement,
		);
		await fireEvent.change(input, {
			target: { files: [new File(["broken"], "Farm_123")] },
		});
		await page.findByText(
			/This file could not be read as a Stardew Valley save/,
		);
		expect(input.disabled).toBe(false);
		expect(
			page.container.querySelector(".file-picker")?.getAttribute("aria-busy"),
		).toBe("false");
		expect(released).toHaveBeenCalledOnce();
		expect(page.queryByText("Opening save…")).toBeNull();
		// Changing languages should translate the rejection without reopening the file.
		await activeLanguage.activate("fr");
		await page.findByText(/Impossible de lire ce fichier/);
		expect(page.getByLabelText("Fichier de sauvegarde")).toBe(input);
		expect(released).toHaveBeenCalledOnce();

		// The browser always supplies the Files token, even in a French UI.
		const dataTransfer = new DataTransfer();
		dataTransfer.items.add(new File(["broken"], "Farm_456"));
		await fireEvent(
			requireInstance(input.closest(".file-picker"), HTMLElement),
			new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }),
		);
		await waitFor(() => expect(released).toHaveBeenCalledTimes(2));
		await page.findByText(/Impossible de lire ce fichier/);
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
	}
});
