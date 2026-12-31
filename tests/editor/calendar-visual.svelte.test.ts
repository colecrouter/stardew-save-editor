import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { Effect, Result } from "effect";
import { expect, it, vi } from "vitest";

import { calendarEventsForMonth } from "../../src/lib/editor/calendar/calendar-events";
import {
	setCalendarDate,
	setCalendarWeather,
} from "../../src/lib/editor/calendar/calendar-operations.ts";
import { CalendarSeason } from "../../src/lib/editor/calendar/calendarSeason";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("previews calendar events without writing until Apply and restores the saved date with Undo", async () => {
	const opened = await openTestEditor(calendarFarmFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Date and weather" }));
		const days = await page.findByRole("group", { name: "Day of month" });
		const before = await opened.model.snapshot();
		const egg = within(days).getByRole("button", {
			name: /^13:.*Egg Festival/,
		});
		await fireEvent.click(egg);
		// Keep draft feedback in the calendar while export waits for Apply or Reload.
		const exportButton = page.getByRole("button", { name: "Export save" });
		expect(exportButton.hasAttribute("disabled")).toBe(true);
		expect(page.getByText("Unapplied date draft.")).toBeTruthy();
		expect(
			page.queryByText("Apply or reload your date draft before exporting."),
		).toBeNull();
		expect(egg.getAttribute("aria-pressed")).toBe("true");
		expect(
			within(days)
				.getByRole("button", { current: "date" })
				.getAttribute("aria-pressed"),
		).toBe("false");
		expect(page.getByText("Egg Festival", { selector: "li" })).toBeTruthy();
		expect((await opened.model.snapshot()).document).toEqual(before.document);
		expect((await opened.model.snapshot()).entries).toEqual(before.entries);
		await fireEvent.input(page.getByRole("spinbutton", { name: "Year" }), {
			target: { value: "3" },
		});
		await fireEvent.input(page.getByRole("spinbutton", { name: "Year" }), {
			target: { value: "" },
		});
		expect(
			page.getByText(
				"Calendar events are unavailable until the year is valid.",
			),
		).toBeTruthy();
		expect((await opened.model.snapshot()).entries).toEqual(before.entries);
		await fireEvent.input(page.getByRole("spinbutton", { name: "Year" }), {
			target: { value: "3" },
		});
		// The complete month is projected from the draft, including seed-based visits,
		// while the saved date/weather remain untouched until explicit submission.
		const current = opened.model.atomBindings.registry.get(
			opened.model.atomBindings.view,
		);
		if (!current) throw new Error("Missing editor view");
		const context = current.calendarEventContext;
		const expected = calendarEventsForMonth(
			{
				year: 3,
				season: CalendarSeason.Spring,
			},
			context,
		).filter((event) => event.kind === "bookseller");
		for (const event of expected)
			expect(
				within(days).getByRole("button", {
					name: new RegExp(`^${event.day}:.*Bookseller`),
				}),
			).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Apply date" }));
		await waitFor(() =>
			Promise.resolve(
				expect(
					opened.model.atomBindings.registry.get(opened.model.atomBindings.view)
						?.calendar.date.day,
				).toBe(13),
			),
		);
		expect((await opened.model.snapshot()).entries).toHaveLength(
			before.entries.length + 1,
		);
		// Staging stays quiet; the explicit Apply announces the committed date.
		await page.findByText(/^Farm date set to .*13/);
		await fireEvent.click(page.getByRole("button", { name: "Undo" }));
		await page.findByText(/^Undid: Set date to /);
		await waitFor(async () =>
			expect((await opened.model.snapshot()).document).toEqual(before.document),
		);
	} finally {
		page.unmount();
		await opened.close();
	}
});

it.each(["failure", "noncompletion"] as const)(
	"restores committed weather after %s",
	async (outcome) => {
		// Day one forces sun, so choose an ordinary spring day for weather edits.
		const document = calendarFarmFixture();
		document.SaveGame.dayOfMonth = 6;
		document.SaveGame.player.stats = {
			Values: [{ key: "daysPlayed", value: 6 }],
		};
		const opened = await openTestEditor(document);
		const page = render(WorkspaceHarness, { model: opened.model });
		try {
			await fireEvent.click(
				page.getByRole("link", { name: "Date and weather" }),
			);
			const select = requireInstance(
				page.getByRole("combobox", {
					name: "Today",
				}),
				HTMLSelectElement,
			);
			const before = select.value;
			const alternative = [...select.options].find(
				(option) => !option.disabled && option.value !== before,
			);
			if (!alternative) throw new Error("Expected another allowed weather");
			// No publication follows a refused command, so this exercises the native
			// DOM value that Svelte's unchanged projection cannot repair by itself.
			const refused = vi
				.spyOn(opened.model.commands, "transact")
				.mockResolvedValue(
					outcome === "failure"
						? Result.fail({
								_tag: "CalendarRuleViolation",
								message: "Refused weather",
							})
						: null,
				);
			await fireEvent.change(select, { target: { value: alternative.value } });
			await waitFor(() => expect(select.value).toBe(before));
			expect(page.queryByText("Refused weather") !== null).toBe(
				outcome === "failure",
			);
			refused.mockRestore();
		} finally {
			page.unmount();
			await opened.close();
		}
	},
);

it("keeps the staged day while translating events, weather and the committed date", async () => {
	const opened = await openTestEditor(calendarFarmFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Date and weather" }));
		const egg = await page.findByRole("button", { name: /^13:.*Egg Festival/ });
		await fireEvent.click(egg);
		await activeLanguage.activate("fr");
		expect(
			await page.findByRole("button", { name: /^13:.*Fête des œufs/ }),
		).toBe(egg);
		expect(egg.getAttribute("aria-pressed")).toBe("true");
		expect(page.getByRole("combobox", { name: "Saison" })).toHaveProperty(
			"value",
			"spring",
		);
		expect(page.getByRole("combobox", { name: "Aujourd’hui" })).toHaveProperty(
			"value",
			"Sun",
		);
		// The editor can still be finishing its initial metadata request.
		const apply = page.getByRole("button", { name: "Appliquer la date" });
		await waitFor(() => expect(apply.hasAttribute("disabled")).toBe(false));
		await fireEvent.click(apply);
		await page.findByText(/^Date de la ferme mise à jour.*Samedi 13 Printemps/);
		expect((await opened.model.snapshot()).document.SaveGame.dayOfMonth).toBe(
			13,
		);
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
		await opened.close();
	}
});

it("translates retained Calendar operations and undoes a weather group as one edit", async () => {
	const opened = await openTestEditor(calendarFarmFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		// A partial command must keep its original year and season after a later edit.
		await opened.model.commands.transact(setCalendarDate({ day: 6 }));
		await opened.model.commands.transact(setCalendarDate({ day: 8, year: 2 }));
		await opened.model.commands.transact(
			Effect.gen(function* () {
				yield* setCalendarWeather("today", "Rain");
				yield* setCalendarWeather("tomorrow", "Rain");
			}),
		);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(await page.findByText("Edit history"));
		const first = await page.findByText(/^Set date to .*Spring 6, Year 1/, {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(first.textContent).toContain("6 Printemps, année 1"),
		);
		// The comparison should show only the final date, independently of history.
		await page.findByText(/8 Printemps, année 2/, { selector: "td" });
		const heading = await page.findByText(
			/^Météo d’aujourd’hui.*Pluie.*Météo de demain.*Pluie/,
			{ selector: "strong" },
		);
		const group = within(requireInstance(heading.closest("li"), HTMLLIElement));
		await fireEvent.click(group.getByText("Opérations de cette modification"));
		expect(group.getByText(/^Météo de demain.*Pluie/)).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(/^Modification annulée.*Météo d’aujourd’hui.*Pluie/);
		expect(group.getByText("Annulée")).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(/^Modification rétablie.*Météo d’aujourd’hui.*Pluie/);
		expect(group.queryByText("Annulée")).toBeNull();
		expect((await opened.model.snapshot()).entries).toHaveLength(3);
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
		await opened.close();
	}
});
