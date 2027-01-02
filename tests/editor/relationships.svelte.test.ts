import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { giftTastesResource } from "../../src/lib/editor/relationships/gift-tastes.ts";
import { relationshipError } from "../../src/lib/editor/relationships/i18n/relationships.svelte.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

// Exercise real full-save projections, the shared farmer selector, and grouped
// field edits together: pending work must never migrate to the next farmer.
it("groups relationship typing and shares selection with Character without retargeting edits", async () => {
	const document = calendarFarmFixture();
	const host = document.SaveGame.player;
	Object.assign(host, {
		friendshipData: [
			{
				key: "Abigail",
				value: { Points: 100, Status: "Friendly", GiftsThisWeek: 0 },
			},
		],
	});
	const guest = structuredClone(host);
	guest.UniqueMultiplayerID = 2n;
	guest.name = "Guest";
	Object.assign(guest, {
		friendshipData: [
			{
				key: "Abigail",
				value: { Points: 700, Status: "Dating", GiftsThisWeek: 2 },
			},
		],
	});
	document.SaveGame.farmhands = [guest];
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Relationships" }));
		await page.findByRole("heading", { level: 1, name: "Relationships" });
		const points = requireInstance(
			page.getByRole("spinbutton", {
				name: "Abigail points",
			}),
			HTMLInputElement,
		);
		points.focus();
		await fireEvent.input(points, { target: { value: "200" } });
		await fireEvent.input(points, { target: { value: "500" } });
		await fireEvent.change(
			requireInstance(
				page.getByRole("combobox", { name: "Farmer" }),
				HTMLSelectElement,
			),
			{
				target: { value: "2" },
			},
		);
		// Submit the farmer switch while both keystrokes may still be queued.
		// A queued snapshot is our completion barrier, so this assertion checks
		// targeting/order rather than timing full-save projections under suite load.
		const snapshot = await opened.model.snapshot();
		expect(
			opened.model.atomBindings.registry.get(
				opened.model.atomBindings.selectedFarmerId,
			),
		).toBe("2");
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("spinbutton", {
						name: "Abigail points",
					}),
					HTMLInputElement,
				).value,
			).toBe("700"),
		);
		expect(snapshot.entries).toHaveLength(1);
		expect(
			opened.model.atomBindings.registry
				.get(opened.model.atomBindings.view)
				?.relationships.find(
					(farmer) => farmer.farmerId === String(host.UniqueMultiplayerID),
				)?.relationships[0]?.points,
		).toBe(500);
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		expect(
			requireInstance(
				page.getByRole("combobox", { name: "Farmer" }),
				HTMLSelectElement,
			).value,
		).toBe("2");
		await opened.model.commands.undo();
		await fireEvent.click(page.getByRole("link", { name: "Relationships" }));
		await page.findByRole("heading", { level: 1, name: "Relationships" });
		await fireEvent.change(
			requireInstance(
				page.getByRole("combobox", { name: "Farmer" }),
				HTMLSelectElement,
			),
			{
				target: { value: String(host.UniqueMultiplayerID) },
			},
		);
		await opened.model.snapshot();
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("spinbutton", {
						name: "Abigail points",
					}),
					HTMLInputElement,
				).value,
			).toBe("100"),
		);

		// Gift matches use the streamed table and still render editable saved rows.
		const search = page.getByRole("searchbox", {
			name: "Search villagers or gifts",
		});
		await fireEvent.input(search, { target: { value: "Amethyst" } });
		expect(
			await page.findByRole("spinbutton", { name: "Abigail points" }),
		).toBeTruthy();
		expect(page.queryByRole("spinbutton", { name: "Alex points" })).toBeNull();

		// An empty result must explain why the list disappeared.
		await fireEvent.input(search, { target: { value: "no-such-villager" } });
		expect(
			await page.findByText("No villagers match your search"),
		).toBeTruthy();

		// Starting a fresh query picks up a failed table request. Switching
		// farmers should recover the same query and filter the new farmer's rows.
		await fireEvent.input(search, { target: { value: "" } });
		const pending =
			Promise.withResolvers<Awaited<typeof giftTastesResource.promise>>();
		const resource = vi
			.spyOn(giftTastesResource, "promise", "get")
			.mockReturnValue(pending.promise);
		try {
			await fireEvent.input(search, { target: { value: "Amethyst" } });
			pending.reject(new Error("Gift tastes unavailable"));
			await page.findByText(/Gift search is unavailable/);
			expect(
				page.queryByRole("spinbutton", { name: "Abigail points" }),
			).toBeNull();
		} finally {
			resource.mockRestore();
		}
		await fireEvent.change(page.getByRole("combobox", { name: "Farmer" }), {
			target: { value: "2" },
		});
		const recovered = await page.findByRole("spinbutton", {
			name: "Abigail points",
		});
		expect(requireInstance(recovered, HTMLInputElement).value).toBe("700");
		expect(requireInstance(search, HTMLInputElement).value).toBe("Amethyst");
		expect(page.queryByText(/Gift search is unavailable/)).toBeNull();
		expect(page.queryByRole("spinbutton", { name: "Alex points" })).toBeNull();
	} finally {
		page.unmount();
		await opened.close();
	}
});

// Missing rows are an explicit editor choice, never opening-time save defaults.
it("keeps absent villagers disabled until added and confirms individual removal", async () => {
	const document = calendarFarmFixture();
	Object.assign(document.SaveGame.player, { friendshipData: [] });
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Relationships" }));
		await page.findByRole("heading", { level: 1, name: "Relationships" });
		const points = () =>
			requireInstance(
				page.getByRole("spinbutton", {
					name: "Alex points",
				}),
				HTMLInputElement,
			);
		expect(points().disabled).toBe(true);
		expect((await opened.model.snapshot()).entries).toHaveLength(0);
		await fireEvent.click(page.getByRole("button", { name: /^Add Alex$/ }));
		await waitFor(() => expect(points().disabled).toBe(false));
		expect(points().value).toBe("0");
		// Projection arrives before the command promise finishes; wait for the
		// membership action to release its pending guard before opening removal.
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("button", {
						name: /^Remove Alex$/,
					}),
					HTMLButtonElement,
				).disabled,
			).toBe(false),
		);
		// Exercise the browser's native modal and form lifecycle.
		const dialog = page
			.getByRole("heading", { name: "Remove Alex?", hidden: true })
			.closest("dialog");
		if (!dialog) throw new Error("Missing relationship confirmation");
		await fireEvent.click(page.getByRole("button", { name: /^Remove Alex$/ }));
		expect(dialog.open).toBe(true);
		expect((await opened.model.snapshot()).entries).toHaveLength(1);
		const form = dialog.querySelector("form");
		if (!form) throw new Error("Missing removal form");
		await fireEvent.submit(form);
		await waitFor(() => expect(points().disabled).toBe(true));
		expect((await opened.model.snapshot()).entries).toHaveLength(2);
		await opened.model.commands.undo();
		await waitFor(() => expect(points().disabled).toBe(false));
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("retains the active gift search and rejected friendship across a language change", async () => {
	const document = calendarFarmFixture();
	Object.assign(document.SaveGame.player, {
		friendshipData: [
			{ key: "Abigail", value: { Points: 100, Status: "Friendly" } },
		],
	});
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Relationships" }));
		await page.findByRole("heading", { level: 1, name: "Relationships" });
		const search = page.getByRole("searchbox", {
			name: "Search villagers or gifts",
		});
		await fireEvent.input(search, { target: { value: "Amethyst" } });
		const points = await page.findByRole("spinbutton", {
			name: "Abigail points",
		});
		points.focus();
		// Eight hearts allow partial progress up to, but excluding, the ninth.
		await fireEvent.input(points, { target: { value: "2250" } });
		const diagnostic =
			"Abigail currently supports at most 2249 friendship points.";
		await page.findByText(diagnostic);
		await activeLanguage.activate("fr");
		await page.findByText(
			"Pour Abigail, la limite actuelle est de 2249 points d’amitié.",
		);
		expect(relationshipError({ message: diagnostic })).toBe(diagnostic);
		expect(page.getByRole("spinbutton", { name: "Points avec Abigail" })).toBe(
			points,
		);
		expect(points.getAttribute("aria-invalid")).toBe("true");
		expect(
			page.getByRole("searchbox", {
				name: "Rechercher un villageois ou un cadeau",
			}),
		).toBe(search);
		await page.findByRole("img", { name: "Améthyste" });
		await fireEvent.input(points, { target: { value: "200" } });
		await fireEvent.blur(points);
		await waitFor(() =>
			expect(points.hasAttribute("aria-invalid")).toBe(false),
		);
		// The French label and failed input did not create additional history entries.
		const snapshot = await opened.model.snapshot();
		expect(snapshot.entries).toHaveLength(1);
		expect(
			snapshot.document.SaveGame.player.friendshipData?.[0]?.value?.Points,
		).toBe(200);
		await fireEvent.input(search, { target: { value: "Améthyste" } });
		expect(
			await page.findByRole("spinbutton", { name: "Points avec Abigail" }),
		).toBe(points);
		await activeLanguage.activate("en");
		expect(
			await page.findByRole("spinbutton", { name: "Abigail points" }),
		).toBe(points);
		await opened.model.commands.undo();
		expect(
			(await opened.model.snapshot()).document.SaveGame.player
				.friendshipData?.[0]?.value?.Points,
		).toBe(100);
		// History and the net difference are independently rendered. Both must
		// relabel the same corrected edit after replay, without a new command.
		await opened.model.commands.redo();
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const entry = await page.findByText(
			"Set friendship points with Abigail to 200",
			{ selector: "strong" },
		);
		const difference = await page.findByText("Abigail · Friendship points");
		await activeLanguage.activate("fr");
		await waitFor(() => {
			expect(entry.textContent).toContain(
				"Fixer les points d’amitié avec Abigail à 200",
			);
			expect(difference.textContent).toContain("Abigail · Points d’amitié");
		});
		expect((await opened.model.snapshot()).entries).toHaveLength(1);
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
		await opened.close();
	}
});
