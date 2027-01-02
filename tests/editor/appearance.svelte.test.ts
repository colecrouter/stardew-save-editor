import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { readAppearances } from "../../src/lib/editor/appearance/appearance-operations.ts";
import { appearanceLayers as projectAppearance } from "../../src/lib/editor/appearance/appearance-preview.ts";
import AppearanceFigure from "../../src/lib/editor/appearance/AppearanceFigure.svelte";
import AppearancePreview from "../../src/lib/editor/appearance/AppearancePreview.svelte";
import { farmerAppearanceResource } from "../../src/lib/editor/appearance/farmer-appearance.ts";
import { itemMetadataResource } from "../../src/lib/editor/inventory/item-metadata.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

const farmerAppearance = await farmerAppearanceResource.promise;
const metadata = await itemMetadataResource.promise;
const appearanceLayers = (farmer: Parameters<typeof projectAppearance>[0]) =>
	projectAppearance(farmer, metadata, farmerAppearance);

it("groups appearance input and preserves the captured farmer when selection changes", async () => {
	const document = calendarFarmFixture();
	const host = document.SaveGame.player;
	Object.assign(host, {
		favoriteThing: "Host favorite",
		hairstyleColor: { R: 10, G: 20, B: 30, A: 255 },
	});
	const guest = structuredClone(host);
	guest.UniqueMultiplayerID = 2n;
	guest.name = "Guest";
	Object.assign(guest, { favoriteThing: "Guest favorite" });
	document.SaveGame.farmhands = [guest];
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		// Unvisited editors must not mount their controls or subscriptions.
		expect(
			page.queryByLabelText("Favorite thing", { selector: "input" }),
		).toBeNull();
		expect(
			page.queryByLabelText("Farming XP", { selector: "input" }),
		).toBeNull();
		expect(page.queryByLabelText("Search villagers")).toBeNull();
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		expect(
			page.getByRole("textbox", { name: "Favorite thing" }),
		).toHaveProperty("value", "Host favorite");
		await fireEvent.click(page.getByRole("link", { name: "Farm settings" }));
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		// Returning to Character must show the same saved value.
		expect(
			page.getByRole("textbox", { name: "Favorite thing" }),
		).toHaveProperty("value", "Host favorite");
		const name = page.getByRole("textbox", { name: "Name" });
		await fireEvent.focus(name);
		await fireEvent.input(name, { target: { value: "A" } });
		await fireEvent.input(name, { target: { value: "Alex" } });
		await fireEvent.blur(name);
		await waitFor(() =>
			expect(requireInstance(name, HTMLInputElement).value).toBe("Alex"),
		);
		// A queued history read waits for every submitted keystroke before inspecting.
		await opened.model.edits.endActive();
		expect((await opened.model.snapshot()).entries).toHaveLength(1);
		await opened.model.commands.undo();
		await waitFor(() =>
			expect(requireInstance(name, HTMLInputElement).value).toBe(host.name),
		);
		const color = page.getByLabelText("Hair color");
		await fireEvent.focus(color);
		await fireEvent.input(color, { target: { value: "#112233" } });
		await fireEvent.input(color, { target: { value: "#445566" } });
		await fireEvent.blur(color);
		await opened.model.edits.endActive();
		expect((await opened.model.snapshot()).entries).toHaveLength(1);
		await opened.model.commands.undo();
		await waitFor(() =>
			expect(requireInstance(color, HTMLInputElement).value).toBe("#0a141e"),
		);
		const favorite = requireInstance(
			page.getByRole("textbox", {
				name: "Favorite thing",
			}),
			HTMLInputElement,
		);
		await fireEvent.focus(favorite);
		await fireEvent.input(favorite, { target: { value: "Moon" } });
		const selectors = page.getAllByRole("combobox", {
			name: "Farmer",
		});
		const visible = selectors.find((element) => !element.closest("[hidden]"));
		if (!visible) throw new Error("Missing visible farmer selector");
		await fireEvent.change(visible, { target: { value: "2" } });
		// Drain only after submitting both edits and selection, retaining the race
		// while separating command completion from DOM publication assertions.
		await opened.model.snapshot();
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("textbox", {
						name: "Favorite thing",
					}),
					HTMLInputElement,
				).value,
			).toBe("Guest favorite"),
		);
		const snapshot = await opened.model.snapshot();
		expect(snapshot.document.SaveGame.player).toMatchObject({
			favoriteThing: "Moon",
		});
		expect(
			readAppearances(snapshot.document).find((view) => view.farmerId === "2")
				?.texts.favorite.value,
		).toBe("Guest favorite");
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("keeps identity and colors available while style and portrait data load", async () => {
	const styles = Promise.withResolvers<typeof farmerAppearance>();
	const request = vi
		.spyOn(farmerAppearanceResource, "promise", "get")
		.mockReturnValue(styles.promise);
	const opened = await openTestEditor(calendarFarmFixture());
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		expect(request).not.toHaveBeenCalled();
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		expect(await page.findByText("Loading style options…")).toBeTruthy();
		expect(page.getByText("Loading farmer preview…")).toBeTruthy();
		expect(
			page.getByRole("textbox", { name: "Name" }).hasAttribute("disabled"),
		).toBe(false);
		expect(page.getByLabelText("Hair color")).toBeTruthy();
		expect(page.queryByRole("spinbutton", { name: "Skin" })).toBeNull();

		styles.resolve(farmerAppearance);
		expect(await page.findByRole("spinbutton", { name: "Skin" })).toBeTruthy();
		await waitFor(() =>
			expect(page.queryByText("Loading farmer preview…")).toBeNull(),
		);
	} finally {
		request.mockRestore();
		page.unmount();
		await opened.close();
	}
});

it("keeps profile edits across internal tabs and links clothing to Inventory", async () => {
	const document = calendarFarmFixture();
	// Seed the editable profile field and the skill vector shown on the other tab.
	Object.assign(document.SaveGame.player, {
		favoriteThing: "Spring rain",
		experiencePoints: [0, 0, 0, 0, 0, 0],
		farmingLevel: 0,
	});
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		expect(page.queryByRole("link", { name: "Appearance" })).toBeNull();
		expect(page.queryByRole("textbox", { name: "Farm name" })).toBeNull();
		expect(page.queryByRole("spinbutton", { name: "Farming XP" })).toBeNull();
		const favorite = requireInstance(
			page.getByRole("textbox", {
				name: "Favorite thing",
			}),
			HTMLInputElement,
		);
		favorite.focus();
		await fireEvent.input(favorite, { target: { value: "Moonflowers" } });
		// Tab changes must finish a focused edit even without a synthetic blur.
		await fireEvent.click(
			page.getByRole("tab", { name: "Skills & progression" }),
		);
		await waitFor(() =>
			expect(page.getByRole("spinbutton", { name: "Farming XP" })).toBeTruthy(),
		);
		expect(page.queryByRole("textbox", { name: "Favorite thing" })).toBeNull();
		expect((await opened.model.snapshot()).entries).toHaveLength(1);
		await fireEvent.click(
			page.getByRole("tab", { name: "Profile & appearance" }),
		);
		expect(page.getByRole("textbox", { name: "Favorite thing" })).toBe(
			favorite,
		);
		expect(favorite.value).toBe("Moonflowers");
		await opened.model.commands.undo();
		await waitFor(() => expect(favorite.value).not.toBe("Moonflowers"));
		const restoredFavorite = favorite.value;
		await fireEvent.click(
			page.getByRole("button", { name: "Edit clothing in Inventory" }),
		);
		// Navigation loads this panel lazily; await module preparation separately.
		await vi.dynamicImportSettled();
		await page.findByRole("heading", { name: "Inventory" });
		await fireEvent.click(page.getByRole("link", { name: "Character" }));
		expect(
			page
				.getByRole("tab", { name: "Profile & appearance" })
				.getAttribute("aria-selected"),
		).toBe("true");
		// Returning from Inventory shows the saved value after Undo.
		expect(
			page.getByRole("textbox", { name: "Favorite thing" }),
		).toHaveProperty("value", restoredFavorite);
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("loads a shipped custom shoe palette and clears it when the portrait changes", async () => {
	// In this wider sheet, palette group 1 starts at x=4 on the first
	// scanline. Sampling the second scanline would produce a different tint.
	const farmer = { gender: "Male", skin: 0, shoes: "daybg:1" };
	const page = render(AppearanceFigure, { preview: appearanceLayers(farmer) });
	const primary = () => {
		const layer = Array.from(
			page.container.querySelectorAll<HTMLElement>(".boots"),
		).at(-1);
		return layer?.style.getPropertyValue("--tint");
	};
	await waitFor(() => expect(primary()).toBe("rgba(35,103,171,1)"));
	await page.rerender({ preview: appearanceLayers({ ...farmer, shoes: "7" }) });
	const fallback = farmerAppearance.shoeColors[7]?.[3]?.slice(0, 3).join(",");
	await waitFor(() => expect(primary()).toBe(`rgba(${fallback},1)`));
});

it("updates an existing portrait warning when the language changes", async () => {
	// A custom hairstyle may be unavailable even when the rest of the
	// portrait renders. Keep the same preview mounted across both languages.
	const page = render(AppearancePreview, {
		preview: { layers: [], gender: "female", notice: "hair" },
	});
	try {
		const portrait = page.getByRole("img", {
			name: "Character appearance preview",
		});
		const warning = page.getByText(
			"This custom hairstyle cannot be previewed.",
		);
		await activeLanguage.activate("fr");
		await waitFor(() => {
			expect(warning.textContent).toContain("cette coiffure personnalisée");
			expect(portrait.getAttribute("aria-label")).toBe(
				"Aperçu de l’apparence du personnage",
			);
		});
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
	}
});
