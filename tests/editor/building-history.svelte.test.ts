import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it } from "vitest";

import {
	adoptAnimal,
	setAnimal,
	setGreenhouseRepaired,
} from "../../src/lib/editor/farm/building-operations.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { COOP_ID } from "../helpers/animalBuildings.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("translates building history and net changes while keeping player names literal", async () => {
	const document = editorFixture();
	const greenhouse = "00000000-0000-4000-8000-000000000123";
	// One housed chicken and an empty slot exercise both edits and additions.
	document.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			greenhouseUnlocked: false,
			buildings: [
				{
					$type: "StardewValley.Buildings.Coop",
					id: COOP_ID,
					buildingType: "Coop",
					daysOfConstructionLeft: 0,
					daysUntilUpgrade: 0,
					indoors: {
						$type: "StardewValley.AnimalHouse",
						name: "Coop",
						animalLimit: 4,
						animalsThatLiveHere: [10n],
						animals: [
							{
								key: 10n,
								value: {
									myID: 10n,
									type: "White Chicken",
									name: "Dot",
									friendshipTowardFarmer: 100,
								},
							},
						],
					},
				},
				{
					$type: "StardewValley.Buildings.GreenhouseBuilding",
					id: greenhouse,
					buildingType: "Greenhouse",
				},
			],
		},
		{ $type: "StardewValley.Locations.FarmHouse", name: "FarmHouse" },
	];
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		const { commands } = opened.model;
		await commands.transact(setGreenhouseRepaired(greenhouse, true));
		await commands.transact(
			adoptAnimal(COOP_ID, "White Chicken", "  Barn  ", "1"),
		);
		await commands.transact(
			setAnimal({ animalId: "10", kind: "friendship", value: 725 }),
		);
		await commands.transact(
			setAnimal({ animalId: "10", kind: "name", value: "Coop" }),
		);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const original = await page.findByText("Set friendship with Dot to 725", {
			selector: "strong",
		});
		await page.findByText("Adopt Barn (White Chicken)", { selector: "strong" });
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(original.textContent).toBe("Amitié avec Dot définie sur 725"),
		);
		await page.findByText("Réparation de la serre", { selector: "strong" });
		await page.findByText("Adoption de Barn (Poulet blanc)", {
			selector: "strong",
		});
		// Review uses the final name. The earlier operation still uses Dot.
		const group = within(
			await page.findByRole("region", { name: "Bâtiments et animaux" }),
		);
		expect(group.getByText("Coop · Amitié")).toBeTruthy();
		expect(group.getByText("Coop · Nom")).toBeTruthy();
		expect(group.getByText("Barn (Poulet blanc)")).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(
			/Modification annulée.*Changement de nom de Dot en Coop/,
		);
		// Undo and Redo rebuild the comparison region for the new revision.
		await page.findByText("Dot · Amitié");
		expect(page.queryByText("Coop · Nom")).toBeNull();
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(
			/Modification rétablie.*Changement de nom de Dot en Coop/,
		);
		await page.findByText("Coop · Amitié");
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
