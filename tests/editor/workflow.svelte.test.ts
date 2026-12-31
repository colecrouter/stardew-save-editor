import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

import { SaveProcessingSync } from "../../src/lib/editor/files/save-processing.ts";
import { editorResources } from "../../src/lib/editor/session/editor-model";
import EditorApp from "../../src/lib/editor/workspace/EditorApp.svelte";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { exportDocument } from "../integration/helpers/codec.ts";

// Keep real file import, backup, export and retry with small save payloads.
describe("application file workflow", () => {
	it("the migrated UI imports, stages one date action, reviews, undoes and closes its session", async () => {
		const backupOriginal = vi.fn<() => Promise<void>>(() => Promise.resolve());
		const page = render(EditorApp, {
			props: {
				processingLayer: SaveProcessingSync,
				backupOriginal,
			},
		});
		try {
			const input = requireInstance(
				page.getByLabelText("Save file"),
				HTMLInputElement,
			);
			const file = new File(
				[exportDocument(calendarFarmFixture())],
				"Farm_123",
			);
			await fireEvent.change(input, { target: { files: [file] } });
			await waitFor(() =>
				expect(page.getByRole("spinbutton", { name: "Year" })).toBeTruthy(),
			);
			await waitFor(() => expect(backupOriginal).toHaveBeenCalledWith(file));
			expect(page.queryByRole("link", { name: "Bundles" })).toBeNull();
			const year = requireInstance(
				page.getByRole("spinbutton", {
					name: "Year",
				}),
				HTMLInputElement,
			);
			await fireEvent.input(year, { target: { value: "3" } });
			expect(
				page
					.getByRole("button", { name: "Export save" })
					.hasAttribute("disabled"),
			).toBe(true);
			await fireEvent.click(page.getByRole("button", { name: "Apply date" }));
			await waitFor(() =>
				expect(page.getByText(/Current save:.*Year 3/)).toBeTruthy(),
			);
			await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
			expect(page.getByText("Edit history")).toBeTruthy();
			expect(
				page.queryByRole("button", { name: "Reverse backpack" }),
			).toBeNull();
			await fireEvent.click(page.getByRole("button", { name: "Undo" }));
			await waitFor(() =>
				expect(
					page.getByText("No exported changes from the imported save."),
				).toBeTruthy(),
			);
			await fireEvent.click(page.getByRole("button", { name: "Exit" }));
			await waitFor(() =>
				expect(editorResources()).toEqual({
					models: 0,
					registries: 0,
					streams: 0,
				}),
			);
			expect(
				requireInstance(page.getByLabelText("Save file"), HTMLInputElement),
			).toBeTruthy();
		} finally {
			page.unmount();
		}
	});

	it("an unreadable compressed file leaves the upload usable for another attempt", async () => {
		const page = render(EditorApp, { processingLayer: SaveProcessingSync });
		try {
			await fireEvent.change(
				requireInstance(page.getByLabelText("Save file"), HTMLInputElement),
				{
					target: { files: [new File(["xyz"], "BadFarm")] },
				},
			);
			await waitFor(() =>
				expect(page.getByRole("alert").textContent).toContain(
					"could not be decompressed",
				),
			);
			expect(
				requireInstance(
					page.getByLabelText("Save file"),
					HTMLInputElement,
				).hasAttribute("disabled"),
			).toBe(false);
			expect(editorResources()).toEqual({
				models: 0,
				registries: 0,
				streams: 0,
			});
		} finally {
			page.unmount();
		}
	});

	it("a failed browser write can be retried without clearing an independent backup warning", async () => {
		// Retry ownership needs real export I/O, not a full-size farm.
		const report = vi.spyOn(console, "error").mockImplementation(() => {});
		const picker = vi
			.fn<
				() => Promise<{
					createWritable: () => Promise<{
						write: () => Promise<void>;
						close: () => Promise<void>;
						abort: () => Promise<void>;
					}>;
				}>
			>()
			// Let the first picker succeed so the failure happens at the write step.
			.mockResolvedValueOnce({
				createWritable: () =>
					Promise.resolve({
						write: () => Promise.reject(new Error("Browser write failed")),
						close: () => Promise.resolve(),
						abort: () => Promise.resolve(),
					}),
			})
			.mockResolvedValue({
				createWritable: () =>
					Promise.resolve({
						write: () => Promise.resolve(),
						close: () => Promise.resolve(),
						abort: () => Promise.resolve(),
					}),
			});
		Object.defineProperty(window, "showSaveFilePicker", {
			configurable: true,
			value: picker,
		});
		const page = render(EditorApp, {
			props: {
				processingLayer: SaveProcessingSync,
				backupOriginal: () => {
					return Promise.reject(
						new DOMException("Backup unavailable", "QuotaExceededError"),
					);
				},
			},
		});
		try {
			await fireEvent.change(
				requireInstance(page.getByLabelText("Save file"), HTMLInputElement),
				{
					target: {
						files: [new File([exportDocument(editorFixture())], "Farm_123")],
					},
				},
			);
			await waitFor(() =>
				expect(page.getByRole("button", { name: "Export save" })).toBeTruthy(),
			);
			await fireEvent.click(page.getByRole("button", { name: "Export save" }));
			await fireEvent.click(
				await page.findByRole("button", { name: "Choose save location" }),
			);
			// The export dialog exposes the write failure and owns the retry action.
			const recovery = await page.findByRole("dialog", {
				name: "Export save",
			});
			const failure = await page.findByText(
				"The edited save couldn't be written to the selected file. Your edits are still open.",
			);
			expect(recovery.contains(failure)).toBe(true);
			await fireEvent.click(
				page.getByRole("button", { name: "Try exporting again" }),
			);
			await waitFor(() => expect(picker).toHaveBeenCalledTimes(2));
			await page.findByText("Save exported");
			await fireEvent.click(page.getByRole("button", { name: "Done" }));
			await waitFor(() =>
				expect(page.queryByRole("dialog", { name: "Export save" })).toBeNull(),
			);
			expect(
				page.getByText(/The original file could not be backed up/),
			).toBeTruthy();
			expect(report).toHaveBeenCalledOnce();
		} finally {
			page.unmount();
			report.mockRestore();
			Reflect.deleteProperty(window, "showSaveFilePicker");
			await waitFor(() =>
				expect(editorResources()).toEqual({
					models: 0,
					registries: 0,
					streams: 0,
				}),
			);
		}
	});
});

it("opens a French session, navigates and downloads under the original filename", async () => {
	// Exercise the real codec while intercepting the browser handoff.
	const download = vi
		.spyOn(HTMLAnchorElement.prototype, "click")
		.mockImplementation(function (this: HTMLAnchorElement) {
			expect(this.download).toBe("Spring_123");
		});
	await activeLanguage.activate("fr");
	const page = render(EditorApp, { processingLayer: SaveProcessingSync });
	try {
		const file = new File(
			[exportDocument(calendarFarmFixture())],
			"Spring_123",
		);
		await fireEvent.change(page.getByLabelText("Fichier de sauvegarde"), {
			target: { files: [file] },
		});
		await fireEvent.click(
			await page.findByRole("link", { name: "Personnage" }),
		);
		expect(page.getByLabelText("Section")).toHaveProperty("value", "character");
		await fireEvent.click(
			page.getByRole("button", { name: "Exporter la sauvegarde" }),
		);
		await fireEvent.click(
			await page.findByRole("button", { name: "Télécharger une copie" }),
		);
		await page.findByText("Téléchargement lancé");
		expect(download).toHaveBeenCalledOnce();
		await fireEvent.click(page.getByRole("button", { name: "Terminé" }));
		await fireEvent.click(page.getByRole("button", { name: "Quitter" }));
		await page.findByLabelText("Fichier de sauvegarde");
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		download.mockRestore();
	}
});

it("reformats the original validation report without reopening the save", async () => {
	const farm = calendarFarmFixture();
	// Pair a warning with an export-blocking error. Neither saved string
	// should be mistaken for a translatable season or location caption.
	farm.SaveGame.locations = (farm.SaveGame.locations ?? []).filter(
		(location) => location?.name !== "Farm",
	);
	farm.SaveGame.player.money = -12;
	farm.SaveGame.player.name = "Spring";
	const backupOriginal = vi.fn<() => Promise<void>>(() => Promise.resolve());
	const page = render(EditorApp, {
		processingLayer: SaveProcessingSync,
		backupOriginal,
	});
	try {
		await fireEvent.change(page.getByLabelText("Save file"), {
			target: { files: [new File([exportDocument(farm)], "Farm_123")] },
		});
		const summary = await page.findByText(
			"Imported save has existing problems",
		);
		await fireEvent.click(summary);
		await page.findByText("Spring's money (-12) is negative");
		await activeLanguage.activate("fr");
		await page.findByText(/Spring.*la somme d’argent \(-12\) est négative/);
		expect(summary.closest("details")?.open).toBe(true);
		expect(backupOriginal).toHaveBeenCalledOnce();
		await fireEvent.click(
			page.getByRole("button", { name: "Exporter la sauvegarde" }),
		);
		await fireEvent.click(
			await page.findByRole("button", { name: "Télécharger une copie" }),
		);
		await page.findByText(
			/Sauvegarde non téléchargée.*Le lieu « Farm » est absent/,
		);
		// Retained dialog feedback should follow the locale without retrying export.
		await activeLanguage.activate("en");
		await page.findByText(
			/Save file not downloaded: Missing the Farm location/,
		);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
	}
});
