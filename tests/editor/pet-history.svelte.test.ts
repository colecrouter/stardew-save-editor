import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { setPet } from "../../src/lib/editor/pets/pet-operations.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import { catId, withPets } from "./pet-fixtures.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("keeps the original pet in history and the final name in translated Review rows", async () => {
	const opened = await openTestEditor(withPets(editorFixture()));
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		// Both pets start as Miso. The new name deliberately looks like a
		// species ID, but only the appearance should translate it to Chat.
		const { commands } = opened.model;
		await commands.transact(
			setPet({ petId: catId, kind: "friendship", value: 725 }),
		);
		await commands.transact(
			setPet({
				petId: catId,
				kind: "appearance",
				value: { petType: "Dog", breedId: "1" },
			}),
		);
		await commands.transact(
			setPet({ petId: catId, kind: "name", value: "Cat" }),
		);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const entry = await page.findByText("Set friendship with Miso to 725", {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(entry.textContent).toBe("Amitié avec Miso définie sur 725"),
		);
		await page.findByText("Nouvelle apparence de Miso : Chien — race 1", {
			selector: "strong",
		});
		const group = within(
			await page.findByRole("region", { name: "Animaux de compagnie" }),
		);
		for (const field of ["Nom", "Amitié", "Espèce", "Race"]) {
			expect(group.getByText(`Cat · ${field}`)).toBeTruthy();
		}
		expect(group.getByRole("cell", { name: "Chat" })).toBeTruthy();
		expect(group.getByRole("cell", { name: "Chien" })).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(
			/Modification annulée.*Changement de nom de Miso en Cat/,
		);
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(
			/Modification rétablie.*Changement de nom de Miso en Cat/,
		);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
