import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("translates the accepted map selections together without splitting a batch on undo", async () => {
	const document = editorFixture();
	document.SaveGame.locations = [
		{
			$type: "StardewValley.Farm",
			name: "Farm",
			terrainFeatures: [
				{
					key: { X: 2, Y: 3 },
					value: {
						$type: "StardewValley.TerrainFeatures.Flooring",
						whichFloor: "8",
					},
				},
				{
					key: { X: 3, Y: 3 },
					value: { $type: "StardewValley.TerrainFeatures.Grass" },
				},
				{
					key: { X: 4, Y: 3 },
					value: { $type: "StardewValley.TerrainFeatures.Grass" },
				},
			],
		},
	];
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		const before = await opened.model.snapshot();
		// The second command covers the same rectangle after flooring is gone.
		// Only grass actually matches, so its label must exclude flooring.
		const scope = { left: 2, right: 4, top: 3, bottom: 3 };
		await opened.model.commands.execute([
			{
				type: "farm-obstacles-remove",
				locationIndex: 0,
				scope,
				groups: ["flooring"],
			},
			{
				type: "farm-obstacles-remove",
				locationIndex: 0,
				scope,
				groups: ["flooring", "grass"],
			},
		]);
		const after = await opened.model.snapshot();
		expect(after.entries).toHaveLength(1);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		// Review groups identical net removals, independent of the two commands.
		await page.findByText("Farm map");
		await page.findByText("2 tiles: (3, 3), (4, 3)");
		const floor = await page.findByText("Cobblestone Path", { selector: "td" });
		const heading = await page.findByText(
			"Remove 1 flooring tile; Remove 2 farm obstacles",
			{ selector: "strong" },
		);
		await fireEvent.click(page.getByText("Operations in this edit"));
		const first = page.getByText("Remove 1 flooring tile", { selector: "li" });
		const second = page.getByText("Remove 2 farm obstacles", {
			selector: "li",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(heading.textContent).toBe(
				"Retrait du revêtement sur 1 case; Retrait de 2 obstacles de la ferme",
			),
		);
		expect(floor.textContent?.trim()).toBe("Chemin pavé");
		page.getByText("Carte de la ferme");
		page.getByText("2 cases : (3, 3), (4, 3)");
		expect(first.textContent?.trim()).toBe("Retrait du revêtement sur 1 case");
		expect(second.textContent?.trim()).toBe(
			"Retrait de 2 obstacles de la ferme",
		);
		// The language change updates presentation only. Undo restores both kinds
		// of terrain and Redo reapplies exactly the original accepted selection.
		expect((await opened.model.snapshot()).entries).toEqual(after.entries);
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(
			/Modification annulée.*Retrait du revêtement sur 1 case.*Retrait de 2 obstacles de la ferme/,
		);
		expect((await opened.model.snapshot()).document).toEqual(before.document);
		await waitFor(() =>
			expect(page.queryByText("Carte de la ferme")).toBeNull(),
		);
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(
			/Modification rétablie.*Retrait du revêtement sur 1 case.*Retrait de 2 obstacles de la ferme/,
		);
		expect((await opened.model.snapshot()).document).toEqual(after.document);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
