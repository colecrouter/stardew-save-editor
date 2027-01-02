import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { readCommunity } from "../../src/lib/editor/community/community-data";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { communityCenterFixture } from "../helpers/fixtures/community-center.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("edits donations, changes membership and projects with Undo and a saved route that survives navigation", async () => {
	const opened = await openTestEditor(communityCenterFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(
			page.getByRole("link", { name: "Community Center & Joja" }),
		);
		const card = await page.findByRole("article", {
			name: "Spring Foraging bundle",
		});
		const checkbox = requireInstance(
			within(card).getAllByRole("checkbox")[0],
			HTMLInputElement,
		);
		const original = checkbox.checked;
		await fireEvent.click(checkbox);
		await waitFor(async () =>
			expect(
				readCommunity((await opened.model.snapshot()).document).bundles.find(
					(row) => row.id === 13,
				)?.requirements[0]?.submitted,
			).toBe(!original),
		);
		await opened.model.commands.undo();
		await waitFor(() => expect(checkbox.checked).toBe(original));
		await fireEvent.click(page.getByRole("button", { name: "Change route" }));
		// Membership is a coordinated action: opening the confirmation changes no save flags.
		expect(
			readCommunity((await opened.model.snapshot()).document).membership,
		).toBe(false);
		const dialog = page.getByRole("dialog");
		await fireEvent.click(
			within(dialog).getByRole("radio", { name: "Joja membership" }),
		);
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Switch to Joja" }),
		);
		// Publishing membership and releasing the modal are asynchronous. Wait for
		// the route-change dialog to close before querying the newly exposed board;
		// a busy CI worker must not mistake the still-modal page for missing controls.
		await waitFor(() => expect(page.queryByRole("dialog")).toBeNull());
		const bridge = await page.findByRole("checkbox", {
			name: "Bridge project complete",
		});
		await fireEvent.click(bridge);
		await waitFor(async () => {
			expect(
				readCommunity((await opened.model.snapshot()).document).rooms.find(
					(room) => room.id === 1,
				)?.restored,
			).toBe(true);
			expect(bridge).toHaveProperty("checked", true);
		});
		await opened.model.commands.undo();
		expect(
			readCommunity((await opened.model.snapshot()).document).theater,
		).toBe(false);
		await fireEvent.click(page.getByRole("link", { name: "Farm settings" }));
		await fireEvent.click(
			page.getByRole("link", { name: "Community Center & Joja" }),
		);
		// Wait for the lazy panel to remount and render the committed Joja route.
		await page.findByRole("region", { name: "Joja development plan" });
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("relabels an open bundle draft, donations and their history without changing the save", async () => {
	const opened = await openTestEditor(communityCenterFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(
			page.getByRole("link", { name: "Community Center & Joja" }),
		);
		const card = await page.findByRole("article", {
			name: "Spring Foraging bundle",
		});
		const before = await opened.model.snapshot();
		await fireEvent.click(
			await within(card).findByRole("button", { name: "Edit requirements" }),
		);
		const dialog = within(page.getByRole("dialog"));
		await fireEvent.click(
			dialog.getByRole("button", { name: "Add requirement" }),
		);

		// A translated category must remain searchable by its saved ID and original
		// English label as well. Cancelling the open draft must leave history empty.
		await activeLanguage.activate("fr");
		const search = await dialog.findByRole("searchbox", {
			name: "Rechercher des objets ou des catégories",
		});
		for (const term of ["œuf", "Any Egg", "-5"]) {
			await fireEvent.input(search, { target: { value: term } });
			expect(
				await dialog.findByRole("button", { name: "N’importe quel œuf" }),
			).toBeTruthy();
		}
		await fireEvent.click(dialog.getByRole("button", { name: "Annuler" }));
		await waitFor(() => expect(page.queryByRole("dialog")).toBeNull());
		expect((await opened.model.snapshot()).entries).toEqual(before.entries);

		const localized = await page.findByRole("article", {
			name: /Paquet «\sCueillette de printemps\s»/,
		});
		const checkbox = requireInstance(
			within(localized).getAllByRole("checkbox")[0],
			HTMLInputElement,
		);
		await fireEvent.click(checkbox);
		await waitFor(async () =>
			expect((await opened.model.snapshot()).entries).toHaveLength(1),
		);
		await fireEvent.click(
			page.getByRole("link", { name: "Vérifier les modifications" }),
		);
		await fireEvent.click(
			await page.findByText("Historique des modifications", {
				selector: "summary",
			}),
		);
		const heading = await page.findByText(
			/Faire un don au paquet .*Cueillette de printemps/,
			{ selector: "strong" },
		);
		expect(
			await page.findByText(/Cueillette de printemps.* · Dons/),
		).toBeTruthy();

		// Switching back must reformat the same receipt without committing an edit.
		await activeLanguage.activate("en");
		await waitFor(() =>
			expect(heading.textContent).toContain("Donate to Spring Foraging"),
		);
		await opened.model.commands.undo();
		expect((await opened.model.snapshot()).document).toEqual(before.document);
	} finally {
		await activeLanguage.activate("en");
		page.unmount();
		await opened.close();
	}
});
