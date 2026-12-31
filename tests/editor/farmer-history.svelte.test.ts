import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { swapFarmers } from "../../src/lib/editor/farmers/farmer-roster-operations.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("translates a recorded reassignment and compares the original farmer’s role and home", async () => {
	const document = calendarFarmFixture();
	const host = document.SaveGame.player;
	// A named cabin is a saved identifier. Only the vanilla farmhouse
	// should change spelling when the comparison switches languages.
	Object.assign(host, { homeLocation: "FarmHouse" });
	document.SaveGame.farmhands = [
		Object.assign(structuredClone(host), {
			UniqueMultiplayerID: 123456789n,
			name: "Guest",
			homeLocation: "CabinGuest",
		}),
	];
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await opened.model.commands.transact(
			swapFarmers("123456789", String(host.UniqueMultiplayerID)),
		);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const entry = await page.findByText("Reassign farmer slots", {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(entry.textContent).toBe(
				"Réattribuer les emplacements des agriculteurs",
			),
		);
		const roster = within(
			await page.findByRole("region", { name: "Ouvriers agricoles" }),
		);
		// Both farmers change role. Verify the direction specifically for the
		// promoted guest so reversing either comparison would fail the test.
		expect(
			roster.getByRole("row", {
				name: /Rôle à la ferme.*Guest.*Ouvrier agricole.*Hôte/,
			}),
		).toBeTruthy();
		expect(
			roster.getByRole("row", {
				name: /Logement attribué.*Guest.*CabinGuest.*Maison de ferme/,
			}),
		).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(/Modification annulée.*Réattribuer les emplacements/);
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(
			/Modification rétablie.*Réattribuer les emplacements/,
		);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
