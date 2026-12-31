import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { setEventSeen } from "../../src/lib/editor/events/event-operations.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("translates both directions of event membership and preserves mod IDs", async () => {
	const document = calendarFarmFixture();
	Object.assign(document.SaveGame.player, {
		UniqueMultiplayerID: 1n,
		eventsSeen: ["Mod.Scene"],
	});
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		// A mod event can be removed without a catalog entry. A known scene
		// keeps its exact ID even when its title changes languages.
		const { commands } = opened.model;
		await commands.transact(
			setEventSeen({ farmerId: "1", id: "Mod.Scene", seen: false }),
		);
		await commands.transact(
			setEventSeen({ farmerId: "1", id: "1", seen: true }),
		);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const entry = await page.findByText(/Mark Abigail.*#1.*as seen/, {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(entry.textContent).toMatch(
				/Marquer.*2 cœurs d’Abigail.*#1.*comme vu/,
			),
		);
		await page.findByText(/Marquer.*Événement Mod.Scene.*non vu/, {
			selector: "strong",
		});
		const group = within(
			await page.findByRole("region", { name: "Événements" }),
		);
		expect(
			group.getByRole("row", { name: /Mod\.Scene.*Vu Non vu/ }),
		).toBeTruthy();
		expect(group.getByRole("row", { name: /Abigail.*Non vu Vu/ })).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(/Modification annulée.*Abigail.*#1/);
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(/Modification rétablie.*Abigail.*#1/);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
