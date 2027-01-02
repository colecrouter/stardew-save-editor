import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { pregnancyError } from "../../src/lib/editor/family/i18n/pregnancy.svelte.ts";
import { readPregnancy } from "../../src/lib/editor/family/pregnancy-data.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

// Exercise the real field controllers and transaction queue, not a callback mock.
// The selected couple owns both the discrete toggle and grouped due-date typing.
it("edits a spouse pregnancy with exact Undo/Redo and leaves other farmers unchanged", async () => {
	const document = calendarFarmFixture();
	const host = document.SaveGame.player;
	Object.assign(host, {
		friendshipData: [
			{
				key: "Abigail",
				value: {
					Status: "Married",
					Points: 2500,
					RoommateMarriage: false,
					WeddingDate: { Year: 1, Season: "spring", DayOfMonth: 1 },
				},
			},
		],
	});
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Relationships" }));
		await page.findByRole("heading", { level: 1, name: "Relationships" });
		// Family planning adds only a compact spouse-row summary until requested.
		const summary = page.getByText("Family planning", { exact: true });
		const disclosure = summary.closest("details");
		if (!disclosure) throw new Error("Missing family-planning disclosure");
		expect(disclosure.open).toBe(false);
		// HappyDOM does not hide closed details from role queries. Browser QA
		// checks visibility; this test opens the native disclosure for field edits.
		disclosure.open = true;
		const expecting = page.getByRole("checkbox", {
			name: "Expecting a baby",
		});
		const reservedDays = page.getByRole("spinbutton", {
			name: "Days until birth",
		});
		expect(reservedDays.hasAttribute("disabled")).toBe(true);
		await fireEvent.click(expecting);
		// The queue barrier checks committed behavior rather than requiring a
		// full-save projection to finish within Testing Library's default second.
		await opened.model.snapshot();
		await waitFor(() =>
			expect(
				page.getByRole("spinbutton", { name: "Days until birth" }),
			).toHaveProperty("value", "14"),
		);
		const days = page.getByRole("spinbutton", { name: "Days until birth" });
		expect(days).toBe(reservedDays);
		expect(days.hasAttribute("disabled")).toBe(false);
		// A rejected count keeps its typed cause until correction. An unrelated
		// failure with identical wording must keep its own diagnostic.
		await fireEvent.input(days, { target: { value: "0" } });
		const message =
			"Choose a valid pregnancy change and a positive whole number of days.";
		await page.findByText(message);
		await activeLanguage.activate("fr");
		await page.findByText(/Choisissez une modification valide de la grossesse/);
		expect(days.getAttribute("aria-invalid")).toBe("true");
		expect(pregnancyError({ message })).toBe(message);
		await activeLanguage.activate("en");
		await page.findByText(message);
		await fireEvent.input(days, { target: { value: "12" } });
		expect(days.getAttribute("aria-invalid")).not.toBe("true");
		// Switching languages mid-gesture must preserve the same field and edit.
		await activeLanguage.activate("fr");
		expect(
			await page.findByRole("spinbutton", { name: "Jours avant la naissance" }),
		).toBe(days);
		expect(disclosure.open).toBe(true);
		expect(disclosure.textContent).toContain("Mariage avec Abigail.");
		await fireEvent.input(days, { target: { value: "10" } });
		await fireEvent.blur(days);

		const committed = await opened.model.snapshot();
		expect(
			readPregnancy(committed.document, String(host.UniqueMultiplayerID))
				.daysUntilBirth,
		).toBe(10);
		expect(committed.entries).toHaveLength(2);
		expect(committed.document.SaveGame.farmhands).toEqual(
			document.SaveGame.farmhands,
		);
		await activeLanguage.activate("en");
		await opened.model.commands.undo();
		await waitFor(() =>
			expect(
				page.getByRole("spinbutton", { name: "Days until birth" }),
			).toHaveProperty("value", "14"),
		);
		await opened.model.commands.redo();
		await waitFor(() =>
			expect(
				page.getByRole("spinbutton", { name: "Days until birth" }),
			).toHaveProperty("value", "10"),
		);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const entries = await page.findAllByText("Set Abigail baby due date", {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(entries[0]?.textContent).toContain(
				"Fixer la date de naissance du bébé avec Abigail",
			),
		);
		expect(await page.findByText("Date de naissance prévue")).toBeTruthy();
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
		await opened.close();
	}
});
