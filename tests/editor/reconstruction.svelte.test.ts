import { fireEvent, waitFor } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { renderTestWorkspace } from "./workspace.ts";

it("follows the reconstruction guide to edit a crop shipment in the public editor", async () => {
	const document = editorFixture();
	// An empty collection is a valid starting point for a new farm.
	document.SaveGame.player.basicShipped = [];
	const opened = await renderTestWorkspace(document, "Rebuild lost progress");
	try {
		const { model, page } = opened;
		// Locations now ships with the public editor. The comparison-only
		// Bundles panel remains hidden in this workspace.
		expect(page.getByRole("link", { name: "Locations" })).toBeTruthy();
		expect(page.queryByRole("link", { name: /^Bundles$/ })).toBeNull();
		const calendarDone = () =>
			page.getByRole("checkbox", {
				name: "Mark Date and weather done",
			});
		await fireEvent.click(calendarDone());
		await fireEvent.click(
			page.getByRole("button", { name: "Date and weather" }),
		);
		expect(page.getByText(/days-played statistic/)).toBeTruthy();
		await fireEvent.click(
			page.getByRole("link", { name: "Rebuild lost progress" }),
		);
		expect(
			page.getByRole("checkbox", {
				name: "Mark Date and weather done",
				checked: true,
			}),
		).toBeTruthy();
		expect((await model.snapshot()).entries).toHaveLength(0);
		await fireEvent.click(page.getByRole("button", { name: "Progress" }));
		await fireEvent.click(
			await page.findByRole("tab", { name: "Shipping collection" }),
		);
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Find a shipping item" }),
			{
				target: { value: "Parsnip" },
			},
		);
		await fireEvent.input(
			page.getByRole("spinbutton", { name: "Parsnip shipped count" }),
			{
				target: { value: "15" },
			},
		);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await waitFor(async () => {
			expect(
				(await model.snapshot()).document.SaveGame.player.basicShipped,
			).toEqual([{ key: "24", value: 15 }]);
		});
	} finally {
		await opened.dispose();
	}
});

it("keeps recovery steps checked across language changes without editing the save", async () => {
	const opened = await renderTestWorkspace(
		editorFixture(),
		"Rebuild lost progress",
	);
	const { page, model } = opened;
	try {
		// Checkmarks belong to the session, independent of the translated caption.
		const step = page.getByRole("checkbox", {
			name: "Mark Date and weather done",
		});
		await fireEvent.click(step);
		await activeLanguage.activate("fr");
		expect(
			await page.findByRole("checkbox", {
				name: /Date et météo/,
				checked: true,
			}),
		).toBe(step);
		expect(
			page.getByText("Indiquez la date dont vous vous souvenez."),
		).toBeTruthy();
		expect((await model.snapshot()).entries).toHaveLength(0);
	} finally {
		await opened.dispose();
		await activeLanguage.activate("en");
	}
});
