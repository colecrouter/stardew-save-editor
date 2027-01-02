import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { EventCopyResource } from "../../src/lib/editor/events/event-copy.svelte.ts";
import { readEvents } from "../../src/lib/editor/events/event-operations.ts";
import { VanillaEvents } from "../../src/lib/editor/events/Events.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireDefined, requireInstance } from "../helpers/assertions.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

async function openEvents() {
	const document = calendarFarmFixture();
	const host = document.SaveGame.player;
	Object.assign(host, {
		eventsSeen: ["1", "Mod.Host_Event"],
		testMetadataeventsSeen: { opaque: "keep" },
	});
	const guest = structuredClone(host);
	guest.UniqueMultiplayerID = 2n;
	guest.name = "Guest";
	Object.assign(guest, {
		eventsSeen: ["2"],
		testMetadataeventsSeen: { opaque: "2" },
	});
	document.SaveGame.farmhands = [guest];
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	await fireEvent.click(page.getByRole("link", { name: "Events" }));
	await page.findByRole("heading", { level: 1, name: "Events" });
	return {
		...opened,
		page,
		hostId: String(host.UniqueMultiplayerID),
		async dispose() {
			page.unmount();
			await opened.close();
		},
	};
}

// Submit independent toggles before selection finishes: each command must retain
// its original farmer and its own discrete history step, even with focus retained.
it("keeps queued event toggles on the original farmer and shares selection across pages", async () => {
	const opened = await openEvents();
	const { page, model } = opened;
	try {
		const first = page.getByRole("checkbox", {
			name: "Abigail's 2 heart event",
		});
		const second = page.getByRole("checkbox", {
			name: "Abigail's 4 heart event",
		});
		expect(requireInstance(first, HTMLInputElement).checked).toBe(true);
		await fireEvent.click(first);
		await fireEvent.click(second);
		await fireEvent.change(
			requireInstance(
				page.getByRole("combobox", { name: "Farmer" }),
				HTMLSelectElement,
			),
			{
				target: { value: "2" },
			},
		);
		const snapshot = await model.snapshot();
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("checkbox", {
						name: "Abigail's 4 heart event",
					}),
					HTMLInputElement,
				).checked,
			).toBe(true),
		);
		expect(
			readEvents(snapshot.document)
				.find((owner) => owner.farmerId === opened.hostId)
				?.seen.map((event) => event.id),
		).toEqual(["Mod.Host_Event", "2"]);
		expect(
			readEvents(snapshot.document)
				.find((owner) => owner.farmerId === "2")
				?.seen.map((event) => event.id),
		).toEqual(["2"]);
		expect(snapshot.entries).toHaveLength(2);
		await model.commands.undo();
		expect(
			readEvents((await model.snapshot()).document)
				.find((owner) => owner.farmerId === opened.hostId)
				?.seen.map((event) => event.id),
		).toEqual(["Mod.Host_Event"]);
		await model.commands.redo();
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		expect(
			requireInstance(
				page.getByRole("combobox", { name: "Farmer" }),
				HTMLSelectElement,
			).value,
		).toBe("2");
	} finally {
		await opened.dispose();
	}
});

it("validates custom IDs and keeps late add/remove work and feedback with its captured farmer", async () => {
	const opened = await openEvents();
	const { page, model } = opened;
	try {
		const input = page.getByRole("textbox", {
			name: "Event ID to mark as seen",
		});
		const add = page.getByRole("button", { name: "Mark as seen" });
		await fireEvent.input(input, { target: { value: "1e3" } });
		expect(requireInstance(add, HTMLButtonElement).disabled).toBe(true);
		await fireEvent.input(input, { target: { value: "00042" } });
		expect(page.getByText("Saved as 42, without leading zeros.")).toBeTruthy();
		await fireEvent.submit(
			requireDefined(requireInstance(add, HTMLButtonElement).closest("form")),
		);
		await fireEvent.change(
			requireInstance(
				page.getByRole("combobox", { name: "Farmer" }),
				HTMLSelectElement,
			),
			{
				target: { value: "2" },
			},
		);
		const snapshot = await model.snapshot();
		expect(
			readEvents(snapshot.document)
				.find((owner) => owner.farmerId === opened.hostId)
				?.seen.some((event) => event.id === "42"),
		).toBe(true);
		expect(
			readEvents(snapshot.document)
				.find((owner) => owner.farmerId === "2")
				?.seen.some((event) => event.id === "42"),
		).toBe(false);
		// The session-wide receipt identifies the farmer whose record changed.
		const firstReceipt = await page.findByText(/.+: Marked #42 as seen\./);
		expect(firstReceipt.textContent).not.toMatch(/^Guest:/);
		// A successful add may clear its input before selection is published.
		// Enter the next ID before waiting for its pending guard to release.
		await fireEvent.input(input, { target: { value: "Mod.Example_Event" } });
		await waitFor(() =>
			expect(requireInstance(add, HTMLButtonElement).disabled).toBe(false),
		);
		await fireEvent.submit(
			requireDefined(requireInstance(add, HTMLButtonElement).closest("form")),
		);
		await model.snapshot();
		await waitFor(() =>
			expect(
				page.getByText("Guest: Marked #Mod.Example_Event as seen."),
			).toBeTruthy(),
		);
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search events" }),
			{
				target: { value: "Mod.Example_Event" },
			},
		);
		const remove = page.getByRole("button", {
			name: "Remove Mod.Example_Event",
		});
		await waitFor(() =>
			expect(requireInstance(remove, HTMLButtonElement).disabled).toBe(false),
		);
		await fireEvent.click(remove);
		await model.snapshot();
		await waitFor(() =>
			expect(
				page.queryByRole("button", { name: "Remove Mod.Example_Event" }),
			).toBeNull(),
		);
		await model.commands.undo();
		await model.snapshot();
		await waitFor(() =>
			expect(
				page.getByRole("button", { name: "Remove Mod.Example_Event" }),
			).toBeTruthy(),
		);
		expect(
			readEvents((await model.snapshot()).document)
				.find((owner) => owner.farmerId === opened.hostId)
				?.seen.some((event) => event.id === "Mod.Example_Event"),
		).toBe(false);
	} finally {
		await opened.dispose();
	}
});

it("bounds mounted controls while search and grouping cover shared events across the catalog", async () => {
	const opened = await openEvents();
	const { page, model } = opened;
	try {
		expect(page.getAllByRole("checkbox")).toHaveLength(24);
		const event = VanillaEvents.find(
			(candidateEvent) => candidateEvent.npcs.length > 1,
		);
		if (!event) throw new Error("Missing shared event fixture");
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search events" }),
			{
				target: { value: event.name },
			},
		);
		const boxes = page.getAllByRole("checkbox", { name: event.name });
		expect(boxes).toHaveLength(event.npcs.length);
		await fireEvent.click(requireDefined(boxes[0]));
		await model.snapshot();
		await waitFor(() =>
			expect(
				page
					.getAllByRole("checkbox", { name: event.name })
					.every((box) => requireInstance(box, HTMLInputElement).checked),
			).toBe(true),
		);
		await fireEvent.change(page.getByRole("combobox", { name: "Group by" }), {
			target: { value: "location" },
		});
		expect(
			page.getByRole("region", { name: `${event.location} events` }),
		).toBeTruthy();
		expect(page.getAllByRole("checkbox", { name: event.name })).toHaveLength(1);
		await fireEvent.change(
			page.getByRole("combobox", { name: "Show events" }),
			{
				target: { value: "unseen" },
			},
		);
		expect(page.queryByRole("checkbox", { name: event.name })).toBeNull();
	} finally {
		await opened.dispose();
	}
});

// The editable ID and the filter are independent drafts. Translating the form
// must preserve both, including the exact spelling of mod-provided IDs.
it("keeps Events search and ID drafts while switching to French", async () => {
	const opened = await openEvents();
	const { page, model } = opened;
	try {
		const search = requireInstance(
			page.getByRole("searchbox", { name: "Search events" }),
			HTMLInputElement,
		);
		const id = requireInstance(
			page.getByRole("textbox", { name: "Event ID to mark as seen" }),
			HTMLInputElement,
		);
		await fireEvent.input(search, { target: { value: "Mod.Host_Event" } });
		await fireEvent.input(id, { target: { value: "Mod.New_Event" } });
		await activeLanguage.activate("fr");
		expect(
			await page.findByRole("searchbox", { name: "Rechercher des événements" }),
		).toBe(search);
		expect(
			page.getByRole("textbox", {
				name: "Identifiant de l’événement à marquer comme vu",
			}),
		).toBe(id);
		expect(id.value).toBe("Mod.New_Event");
		expect(search.value).toBe("Mod.Host_Event");
		expect(
			page.getByRole("button", { name: "Retirer Mod.Host_Event" }),
		).toBeTruthy();
		await fireEvent.click(
			page.getByRole("button", { name: "Marquer comme vu" }),
		);
		await waitFor(() => expect(id.value).toBe(""));
		expect(
			(await model.snapshot()).document.SaveGame.player.eventsSeen,
		).toContain("Mod.New_Event");
	} finally {
		await opened.dispose();
		await activeLanguage.activate("en");
	}
});

it("searches the active language and keeps the same checkbox for an event ID", async () => {
	const opened = await openEvents();
	const { page, model } = opened;
	try {
		const search = page.getByRole("searchbox", { name: "Search events" });
		await fireEvent.change(page.getByRole("combobox", { name: "Group by" }), {
			target: { value: "location" },
		});
		// French prose becomes searchable when the editor switches to French.
		await fireEvent.input(search, {
			target: { value: "aventures du roi de la prairie" },
		});
		expect(
			page.queryByRole("checkbox", { name: "Abigail's 2 heart event" }),
		).toBeNull();
		// Limit the list to recorded events so the short ID fits on the first page.
		await fireEvent.change(
			page.getByRole("combobox", { name: "Show events" }),
			{
				target: { value: "seen" },
			},
		);
		await fireEvent.input(search, { target: { value: "1" } });
		const box = await page.findByRole("checkbox", {
			name: "Abigail's 2 heart event",
		});
		const venue = page.getByRole("region", {
			name: "Pierre's General Store events",
		});
		await activeLanguage.activate("fr");
		const frenchName = "Événement à 2 cœurs d’Abigail";
		expect(await page.findByRole("checkbox", { name: frenchName })).toBe(box);
		expect(
			page.getByRole("region", { name: /Magasin général de Pierre/ }),
		).toBe(venue);
		expect(page.getByText(/Aventures du roi de la prairie/i)).toBeTruthy();

		await fireEvent.input(search, {
			target: { value: "Magasin general de Pierre" },
		});
		expect(page.getByRole("checkbox", { name: frenchName })).toBe(box);
		await fireEvent.click(box);
		expect(
			(await model.snapshot()).document.SaveGame.player.eventsSeen,
		).toEqual(["Mod.Host_Event"]);
	} finally {
		await opened.dispose();
		await activeLanguage.activate("en");
	}
});

it("shows an explicit failure and retry when French event copy fails", async () => {
	const opened = await openEvents();
	const { page } = opened;
	const copySpy = vi
		.spyOn(EventCopyResource.prototype, "load")
		.mockRejectedValueOnce(new Error("offline"));
	try {
		await activeLanguage.activate("fr");
		const alert = await page.findByRole("alert");
		// Never silently substitute English vanilla events when French copy fails.
		expect(
			page.queryByRole("checkbox", { name: "Abigail's 2 heart event" }),
		).toBeNull();
		// Custom saved event IDs remain editable without vanilla copy.
		expect(
			page.getByRole("button", { name: "Retirer Mod.Host_Event" }),
		).toBeTruthy();

		// Clicking Retry invokes LocalizedResource.retry() and loads French copy.
		await fireEvent.click(within(alert).getByRole("button"));
		expect(
			await page.findByRole("checkbox", {
				name: "Événement à 2 cœurs d’Abigail",
			}),
		).toBeTruthy();
		expect(page.queryByRole("alert")).toBeNull();
		expect(copySpy).toHaveBeenCalledTimes(2);
	} finally {
		copySpy.mockRestore();
		await activeLanguage.activate("en");
		await opened.dispose();
	}
});
