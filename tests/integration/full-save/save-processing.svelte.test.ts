import { Result } from "effect";
import { expect, it, vi } from "vitest";
import { commands } from "vitest/browser";

import { SaveProcessingBrowser } from "../../../src/lib/editor/files/save-processing-browser.ts";
import {
	openEditor,
	openEditorBlob,
} from "../../../src/lib/editor/session/editor-model.ts";
import { isRecord } from "../../../src/lib/shared/unknown.ts";
import { editorFixture } from "../../helpers/fixtures/document.ts";
import { exportDocument, parser } from "../helpers/codec.ts";

// Tag each observed native worker with its test's identifier so Playwright can
// distinguish it from workers on other test frames or awaiting termination.
function observedWorkerUrl(script: string | URL, id: string): URL {
	const url = new URL(script, location.href);
	url.searchParams.set("testWorker", id);
	return url;
}

it("round-trips a synthetic save through Chromium's native worker and transfers an owned byte copy", async () => {
	// The full-save Node worker and built-app smoke cover the public fixture.
	const xml = exportDocument(editorFixture());
	const bytes = new TextEncoder().encode(xml);
	const original = bytes.slice();
	const transfers: Array<{ before: number; after: number }> = [];
	const NativeWorker = Worker;
	const workerId = crypto.randomUUID();

	// Observe the real postMessage call so a copied RPC payload cannot satisfy
	// the transfer assertion unless Chromium detaches the sender's buffer.
	vi.stubGlobal(
		"Worker",
		class extends NativeWorker {
			constructor(script: string | URL, options?: WorkerOptions) {
				super(observedWorkerUrl(script, workerId), options);
			}

			override postMessage(
				message: unknown,
				options?: StructuredSerializeOptions | Transferable[],
			) {
				const buffers = (
					Array.isArray(options) ? options : (options?.transfer ?? [])
				).filter((value) => value instanceof ArrayBuffer);
				const before = buffers.map((buffer) => buffer.byteLength);
				super.postMessage(
					message,
					Array.isArray(options) ? { transfer: options } : options,
				);
				buffers.forEach((buffer, index) => {
					transfers.push({
						before: before[index] ?? 0,
						after: buffer.byteLength,
					});
				});
			}
		},
	);
	try {
		const opened = await openEditor(SaveProcessingBrowser, bytes);
		try {
			await commands.trackSaveWorkerTransfers(workerId);
			const result = await opened.model.commands.export();
			expect.assert(
				result && Result.isSuccess(result),
				"Expected worker export to succeed",
			);
			// Compare decoded values because the codec can canonicalize XML spellings.
			expect(parser.parse(new TextDecoder().decode(result.success))).toEqual(
				parser.parse(xml),
			);
			expect(await commands.readSaveWorkerTransfers(workerId)).toContainEqual([
				result.success.byteLength,
				0,
			]);
			expect(transfers).toContainEqual({
				before: original.byteLength,
				after: 0,
			});
			expect(bytes.byteLength).toBe(original.byteLength);
			expect(bytes.every((byte, index) => byte === original[index])).toBe(true);
		} finally {
			await opened.close();
		}
	} finally {
		vi.unstubAllGlobals();
	}
});

it("recovers from blocked startup and terminates native workers with work pending", async () => {
	const bytes = new TextEncoder().encode(exportDocument(editorFixture()));
	const NativeWorker = Worker;
	const terminated = vi.fn<() => void>();
	const importPending = vi.fn<() => void>();
	const controller = new AbortController();
	let blockImport = true;
	const exportPending = vi.fn<() => void>();
	let blockStartup = true;

	// Simulate a browser policy rejection once. The retry must create and
	// dispose a real worker instead of retaining failed startup state.
	vi.stubGlobal(
		"Worker",
		class extends NativeWorker {
			constructor(script: string | URL, options?: WorkerOptions) {
				if (blockStartup) {
					blockStartup = false;
					throw new DOMException(
						"Worker blocked for this attempt",
						"SecurityError",
					);
				}
				super(script, options);
			}

			override postMessage(
				message: unknown,
				options?: StructuredSerializeOptions | Transferable[],
			) {
				const request: unknown =
					Array.isArray(message) && message[0] === 0 ? message[1] : undefined;
				// Hold requests before posting so cancellation can be tested
				// independently of the worker's execution time.
				if (
					isRecord(request) &&
					request["tag"] === "importBlob" &&
					blockImport
				) {
					importPending();
					return;
				}
				if (isRecord(request) && request["tag"] === "exportSave") {
					exportPending();
					return;
				}
				super.postMessage(
					message,
					Array.isArray(options) ? { transfer: options } : options,
				);
			}

			override terminate() {
				terminated();
				super.terminate();
			}
		},
	);
	try {
		await expect(openEditor(SaveProcessingBrowser, bytes)).rejects.toThrow(
			"Worker blocked for this attempt",
		);
		// Cancel the first real endpoint while it owns a pending Blob request.
		const opening = openEditorBlob(
			SaveProcessingBrowser,
			new Blob([bytes]),
			{},
			{ signal: controller.signal },
		);
		const canceled = opening.then(
			() => false,
			() => true,
		);
		await expect.poll(() => importPending.mock.calls.length).toBe(1);
		controller.abort();
		expect(await canceled).toBe(true);
		expect(terminated).toHaveBeenCalledOnce();

		blockImport = false;
		const opened = await openEditorBlob(
			SaveProcessingBrowser,
			new Blob([bytes]),
		);
		try {
			const pending = opened.model.commands.export();
			await expect.poll(() => exportPending.mock.calls.length).toBe(1);
			expect(terminated).toHaveBeenCalledOnce();
			await opened.close();
			expect(await pending).toBeNull();
			expect(terminated).toHaveBeenCalledTimes(2);
		} finally {
			await opened.close();
		}
	} finally {
		controller.abort();
		vi.unstubAllGlobals();
	}
});

it("reports an in-flight worker error and retries export through a replacement worker", async () => {
	const bytes = new TextEncoder().encode(exportDocument(editorFixture()));
	const blob = new Blob([bytes]);
	// Browser import passes the original Blob to the worker. A byte conversion
	// at the call site would move file reads back to the main thread.
	const read = vi.spyOn(blob, "arrayBuffer");
	const stream = vi.spyOn(blob, "stream");
	const NativeWorker = Worker;
	const workerId = crypto.randomUUID();
	vi.stubGlobal(
		"Worker",
		class extends NativeWorker {
			constructor(script: string | URL, options?: WorkerOptions) {
				super(observedWorkerUrl(script, workerId), options);
			}
		},
	);
	const opened = await openEditorBlob(SaveProcessingBrowser, blob).catch(
		(error: unknown) => {
			vi.unstubAllGlobals();
			throw error;
		},
	);
	try {
		expect(read).not.toHaveBeenCalled();
		expect(stream).not.toHaveBeenCalled();
		await commands.trackSaveWorkerTransfers(workerId, true);
		const failed = await opened.model.commands.export();
		expect(failed && Result.isFailure(failed) && failed.failure._tag).toBe(
			"SaveExportFailed",
		);
		const retried = await opened.model.commands.export();
		expect.assert(
			retried && Result.isSuccess(retried),
			"Expected export retry to succeed",
		);
		expect(parser.parse(new TextDecoder().decode(retried.success))).toEqual(
			parser.parse(new TextDecoder().decode(bytes)),
		);
	} finally {
		await opened.close().finally(() => vi.unstubAllGlobals());
	}
});

it("reports a worker module load failure and opens a fresh endpoint on retry", async () => {
	const bytes = new TextEncoder().encode(exportDocument(editorFixture()));
	const NativeWorker = Worker;
	let failLoad = true;

	// Construct a real endpoint whose first module cannot load. A constructor
	// exception cannot exercise the asynchronous browser error path.
	vi.stubGlobal(
		"Worker",
		class extends NativeWorker {
			constructor(script: string | URL, options?: WorkerOptions) {
				const source = failLoad
					? new URL("__missing_save_worker__.js", location.href)
					: script;
				failLoad = false;
				super(source, options);
			}
		},
	);
	try {
		await expect(
			openEditor(SaveProcessingBrowser, bytes),
		).rejects.toMatchObject({
			stage: "worker",
		});
		const opened = await openEditor(SaveProcessingBrowser, bytes);
		try {
			expect(
				(await opened.model.snapshot()).document.SaveGame.player.name,
			).toBe("Host");
		} finally {
			await opened.close();
		}
	} finally {
		vi.unstubAllGlobals();
	}
});
