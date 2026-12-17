import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { Effect, Result } from "effect";
import { openDB } from "idb";
import { beforeEach, expect, it, vi } from "vitest";

import {
	deleteOriginalBackup,
	downloadOriginalBackup,
	readOriginalBackups,
	runBackupCommand,
} from "../../src/lib/editor/files/backup-operations";
import BackupPanel from "../../src/lib/editor/files/BackupPanel.svelte";
import * as downloads from "../../src/lib/editor/files/downloadSave";
import { SaveProcessingSync } from "../../src/lib/editor/files/save-processing.ts";
import {
	openOriginalBackupStore,
	saveOriginalBackup,
} from "../../src/lib/editor/files/saveBackups";
import EditorApp from "../../src/lib/editor/workspace/EditorApp.svelte";
import { requireDefined, requireRecord } from "../helpers/assertions.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { exportDocument } from "../integration/helpers/codec.ts";

// Backup ownership depends on original bytes, not on the size of the farm.
const fullSaveXml = exportDocument(editorFixture());
beforeEach(async () => {
	const db = await openOriginalBackupStore();
	try {
		await db.clear("files");
	} finally {
		db.close();
	}
});

it("reads original byte formats newest first without rewriting wrappers, then deletes only the captured key", async () => {
	const db = await openOriginalBackupStore();
	const legacy = {
		name: "OldFarm",
		data: "<SaveGame />",
		type: "text/text",
		size: 12,
		lastModified: 1,
		customModData: { opaque: "007" },
	};
	let oldKey: number;
	try {
		oldKey = Number(await db.add("files", legacy));
	} finally {
		db.close();
	}
	const bytes = new Uint8Array([120, 156, 255, 0, 128, 42]);
	await saveOriginalBackup(
		new File([bytes], "CompressedFarm", {
			lastModified: 2,
			type: "application/octet-stream",
		}),
	);
	const rows = await Effect.runPromise(readOriginalBackups());
	expect(rows.map((row) => row.name)).toEqual(["CompressedFarm", "OldFarm"]);
	const latest = rows[0],
		oldest = rows[1];
	if (!latest?.file || !oldest?.file)
		throw new Error("Missing original backup");
	expect(new Uint8Array(await latest.file.arrayBuffer())).toEqual(bytes);
	expect(await oldest.file.text()).toBe("<SaveGame />");
	expect(oldest.file.lastModified).toBe(1);
	const check = await openDB("backups", 1);
	try {
		expect(await check.get("files", oldKey)).toEqual(legacy);
	} finally {
		check.close();
	}
	await Effect.runPromise(deleteOriginalBackup(latest.key));
	const remaining = await Effect.runPromise(readOriginalBackups());
	expect(remaining.map((row) => row.key)).toEqual([oldKey]);
	expect(remaining[0]?.rowId).toBe(oldest.rowId);
});

it("retains malformed archive data and exposes it as an unavailable row instead of clearing other backups", async () => {
	const db = await openOriginalBackupStore();
	const broken = {
		name: "Broken",
		data: "%%%",
		encoding: "base64",
		type: "text/text",
		size: 3,
		lastModified: 1,
		untouched: "opaque",
	};
	let key: number;
	try {
		key = Number(await db.add("files", broken));
	} finally {
		db.close();
	}
	await saveOriginalBackup(new File(["valid original"], "ValidFarm"));
	const rows = await Effect.runPromise(readOriginalBackups());
	expect(rows).toHaveLength(2);
	// Vitest types asymmetric matchers as any. Keep expected matcher values
	// unknown so they cannot weaken the surrounding saved-data assertions.
	expect(rows.find((row) => row.key === key)).toMatchObject({
		name: "Broken",
		file: undefined,
		reason: expect.any(String) as unknown,
	});
	const check = await openDB("backups", 1);
	try {
		expect(await check.get("files", key)).toEqual(broken);
		expect(await check.count("files")).toBe(2);
	} finally {
		check.close();
	}
});

it("downloads the restored File and original filename, while browser failures stay typed", async () => {
	const bytes = new Uint8Array([120, 156, 0, 255]);
	const file = new File([bytes], "Farm_123", { lastModified: 3 });
	const download = vi.mocked(downloads.downloadSave).mockResolvedValue(true);
	try {
		expect(await Effect.runPromise(downloadOriginalBackup(file))).toBe(true);
		expect(download).toHaveBeenCalledWith(file, "Farm_123", undefined);
		expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
		download.mockRejectedValue(
			new DOMException("Unavailable", "NotAllowedError"),
		);
		expect(
			Result.isFailure(
				await Effect.runPromise(Effect.result(downloadOriginalBackup(file))),
			),
		).toBe(true);
	} finally {
		download.mockRestore();
	}
});

it("requires explicit confirmation for deletion and leaves originals untouched when cancelled", async () => {
	await saveOriginalBackup(new File(["source bytes"], "Farm_123"));
	const page = render(BackupPanel, {
		onopen: vi.fn<() => Promise<void>>(() => Promise.resolve()),
	});
	try {
		const card = within(
			await page.findByRole("article", { name: "Farm_123 backup" }),
		);
		await fireEvent.click(card.getByRole("button", { name: "Delete backup" }));
		const dialog = page.getByRole("dialog", {
			name: "Delete this original backup?",
		});
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Cancel" }),
		);
		expect(await Effect.runPromise(readOriginalBackups())).toHaveLength(1);
		await fireEvent.click(card.getByRole("button", { name: "Delete backup" }));
		await fireEvent.click(
			within(page.getByRole("dialog")).getByRole("button", {
				name: "Delete backup",
			}),
		);
		await waitFor(() =>
			expect(
				page.getByText("No original backups are stored in this browser."),
			).toBeTruthy(),
		);
		expect(await Effect.runPromise(readOriginalBackups())).toHaveLength(0);
	} finally {
		page.unmount();
	}
});

it("downloads and opens a legacy archive entry without appending a duplicate backup", async () => {
	// Populate the same IndexedDB store with the old text wrapper.
	const db = await openOriginalBackupStore();
	try {
		await db.add("files", {
			name: "ArchivedFarm",
			data: fullSaveXml,
			type: "text/xml",
			size: new TextEncoder().encode(fullSaveXml).length,
			lastModified: 12,
		});
	} finally {
		db.close();
	}
	const backup = vi.fn<(file: File) => Promise<void>>(saveOriginalBackup);
	const download = vi.mocked(downloads.downloadSave).mockResolvedValue(true);
	const page = render(EditorApp, {
		processingLayer: SaveProcessingSync,
		backupOriginal: backup,
		showBackups: true,
	});
	try {
		// A direct archive entry opens the disclosure and uses the same
		// original bytes and filename for both download and import.
		await fireEvent.click(
			await page.findByRole("button", { name: "Download original" }),
		);
		await waitFor(() => expect(download).toHaveBeenCalledOnce());
		const [file, filename] = requireDefined(download.mock.calls[0]);
		expect(filename).toBe("ArchivedFarm");
		expect(await file.text()).toBe(fullSaveXml);
		await fireEvent.click(page.getByRole("button", { name: "Open original" }));
		await page.findByRole("button", { name: "Export save" });
		expect(backup).not.toHaveBeenCalled();
		expect(await Effect.runPromise(readOriginalBackups())).toHaveLength(1);
	} finally {
		page.unmount();
		download.mockRestore();
	}
});

it("keeps expected failures typed and reports defects without an unhandled UI rejection", async () => {
	const report = vi.fn<() => void>();
	const rejected = await runBackupCommand(
		deleteOriginalBackup(undefined),
		report,
	);
	expect(rejected && Result.isFailure(rejected)).toBe(true);
	expect(report).not.toHaveBeenCalled();
	const logging = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		expect(
			await runBackupCommand(Effect.die(new Error("unexpected")), report),
		).toBeNull();
		expect(report).toHaveBeenCalledOnce();
		expect(logging).toHaveBeenCalledOnce();
	} finally {
		logging.mockRestore();
	}
});

it("reports unexpected download implementation failures as defects rather than storage denials", async () => {
	const file = new File(["bytes"], "Farm");
	const download = vi
		.mocked(downloads.downloadSave)
		.mockRejectedValue(new TypeError("broken implementation"));
	const log = vi.spyOn(console, "error").mockImplementation(() => {}),
		report = vi.fn<() => void>();
	try {
		expect(
			await runBackupCommand(downloadOriginalBackup(file), report),
		).toBeNull();
		expect(report).toHaveBeenCalledOnce();
		expect(log).toHaveBeenCalledOnce();
	} finally {
		download.mockRestore();
		log.mockRestore();
	}
});

it("does not let duplicate uploads evict distinct originals, while changed revisions retain the same filename", async () => {
	// Metadata can change when a browser reconstructs a File; protection is about
	// the exact bytes and export filename, not lastModified or MIME labels.
	const bytes = new Uint8Array([120, 156, 255, 0, 128]);
	await saveOriginalBackup(new File([bytes], "Farm_123", { lastModified: 1 }));
	for (let index = 0; index < 4; index++)
		await saveOriginalBackup(new File([`other-${index}`], `Other_${index}`));
	const db = await openOriginalBackupStore();
	try {
		const before = await db.getAll("files");
		await Promise.all(
			Array.from({ length: 3 }, (_, index) =>
				saveOriginalBackup(
					new File([bytes], "Farm_123", {
						lastModified: 100 + index,
						type: "application/octet-stream",
					}),
				),
			),
		);
		expect(await db.getAll("files")).toEqual(before);
		// A newer saved revision must not be mistaken for the protected original.
		await saveOriginalBackup(
			new File([new Uint8Array([...bytes, 42])], "Farm_123"),
		);
		const after: unknown[] = await db.getAll("files");
		expect(after).toHaveLength(5);
		expect(requireRecord(after[0])["name"]).toBe("Other_0");
		const latest = (await Effect.runPromise(readOriginalBackups()))[0]?.file;
		if (!latest) throw new Error("Missing updated original");
		expect(new Uint8Array(await latest.arrayBuffer())).toEqual(
			new Uint8Array([...bytes, 42]),
		);
	} finally {
		db.close();
	}
});

it("deduplicates legacy UTF-8 originals and canonicalizes valid binary entries without rewriting their wrappers", async () => {
	const db = await openOriginalBackupStore();
	const legacy = {
		name: "OldFarm",
		data: "<SaveGame>é🌻</SaveGame>",
		lastModified: 1,
		size: 1,
		type: "text/plain",
		opaque: "kept",
	};
	const binary = {
		name: "BinaryFarm",
		data: " /wA ",
		encoding: "base64",
		lastModified: 2,
		size: 2,
		type: "",
		opaque: "also kept",
	};
	const malformed = { ...binary, name: "BrokenFarm", data: "%%%" };
	try {
		await db.add("files", legacy);
		await db.add("files", binary);
		await db.add("files", malformed);
		await saveOriginalBackup(new File([legacy.data], legacy.name));
		await saveOriginalBackup(new File([new Uint8Array([255, 0])], binary.name));
		expect(await db.getAll("files")).toEqual([legacy, binary, malformed]);
		await saveOriginalBackup(new File(["valid"], malformed.name));
		const rows = await db.getAll("files");
		expect(rows).toHaveLength(4);
		expect(rows[2]).toEqual(malformed);
	} finally {
		db.close();
	}
});

it.each(["browser", "defect"] as const)(
	"classifies automatic backup %s without blocking the opened save",
	async (kind) => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		const page = render(EditorApp, {
			processingLayer: SaveProcessingSync,
			backupOriginal: () => {
				if (kind === "browser")
					return Promise.reject(
						new DOMException("No space", "QuotaExceededError"),
					);
				return Promise.reject(new TypeError("writer bug"));
			},
		});
		try {
			await fireEvent.change(page.getByLabelText("Save file"), {
				target: { files: [new File([fullSaveXml], "Farm_123")] },
			});
			await page.findByRole("button", { name: "Export save" });
			await page.findByText(
				kind === "browser"
					? /The original file could not be backed up/
					: "The backup action could not be completed. Please try again.",
			);
			expect(log).toHaveBeenCalledTimes(kind === "browser" ? 0 : 1);
			expect(
				page
					.getByRole("button", { name: "Export save" })
					.hasAttribute("disabled"),
			).toBe(false);
		} finally {
			page.unmount();
			log.mockRestore();
		}
	},
);

// Browser ESM exports are immutable. Hoisted spies keep the real implementations
// while allowing individual tests to replace the module boundary they observe.
vi.mock("../../src/lib/editor/files/downloadSave", { spy: true });
