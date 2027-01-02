import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

it("translates appearance choices and history while retaining literal favorite text", async () => {
	const document = calendarFarmFixture();
	Object.assign(document.SaveGame.player, {
		name: "Alex",
		gender: "Male",
		favoriteThing: "Rain",
	});
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		const favorite = page.getByRole("textbox", { name: "Favorite thing" });
		// This text is also a valid gender token. Only the gender field should
		// translate it, even while the favorite control has an open gesture.
		await fireEvent.focus(favorite);
		await fireEvent.input(favorite, { target: { value: "Female" } });
		await activeLanguage.activate("fr");
		expect(await page.findByRole("textbox", { name: "Chose préférée" })).toBe(
			favorite,
		);
		await fireEvent.blur(favorite);
		const gender = page.getByRole("combobox", { name: "Genre" });
		await fireEvent.change(gender, { target: { value: "Female" } });
		await opened.model.edits.endActive();
		await waitFor(async () =>
			expect(
				(await opened.model.snapshot()).document.SaveGame.player.gender,
			).toBe("Female"),
		);
		await activeLanguage.activate("en");
		await fireEvent.click(
			await page.findByRole("link", { name: "Review changes" }),
		);
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const entry = await page.findByText("Alex · Gender: Female", {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(entry.textContent).toMatch(/Alex · Genre.*Féminin/),
		);
		const section = within(
			await page.findByRole("region", { name: "Apparence" }),
		);
		expect(
			section.getByRole("row", { name: /Chose préférée.*Rain.*Female/ }),
		).toBeTruthy();
		expect(
			section.getByRole("row", { name: /Genre.*Masculin.*Féminin/ }),
		).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(/Modification annulée.*Alex · Genre.*Féminin/);
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(/Modification rétablie.*Alex · Genre.*Féminin/);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});

it("keeps rejected style feedback on the same field through a language change", async () => {
	const document = calendarFarmFixture();
	document.SaveGame.player.skin = 1;
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		const skin = await page.findByRole("spinbutton", { name: "Skin" });
		// An out-of-range index must reach domain validation without changing
		// the saved choice. Restore the original value after switching languages.
		await fireEvent.focus(skin);
		await fireEvent.input(skin, { target: { value: "9999" } });
		await page.findByText("Choose a valid appearance value.");
		await activeLanguage.activate("fr");
		await page.findByText("Choisissez une valeur d’apparence valide.");
		expect(page.getByRole("spinbutton", { name: "Teint" })).toBe(skin);
		expect(skin.getAttribute("aria-invalid")).toBe("true");
		await fireEvent.input(skin, { target: { value: "1" } });
		await fireEvent.blur(skin);
		await waitFor(() => expect(skin.hasAttribute("aria-invalid")).toBe(false));
		expect((await opened.model.snapshot()).document.SaveGame.player.skin).toBe(
			1,
		);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
