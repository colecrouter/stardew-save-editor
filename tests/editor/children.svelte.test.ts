import { expect, it, vi } from "vitest";

import { readChildren } from "../../src/lib/editor/family/children-data.ts";
import { itemConstructionResource } from "../../src/lib/editor/inventory/item-construction.svelte.ts";
import { itemMetadataResource } from "../../src/lib/editor/inventory/item-metadata.ts";
import { giftTastesResource } from "../../src/lib/editor/relationships/gift-tastes.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";
import { childrenFixture } from "./children-fixture.ts";
import { renderBrowserWorkspace } from "./workspace-browser.ts";

it("recovers hat and gift searches from a shared metadata retry and preserves the child draft", async () => {
	// Hold the first shared request before mounting either metadata consumer.
	// The model starts without its usual preloaded test catalog.
	const metadata =
		Promise.withResolvers<Awaited<typeof itemMetadataResource.promise>>();
	const giftTastes = await giftTastesResource.promise;
	const pendingTastes = Promise.withResolvers<typeof giftTastes>();
	const resource = vi
		.spyOn(itemMetadataResource, "promise", "get")
		.mockReturnValue(metadata.promise);
	const tastesResource = vi
		.spyOn(giftTastesResource, "promise", "get")
		.mockReturnValue(pendingTastes.promise);
	let opened: Awaited<ReturnType<typeof renderBrowserWorkspace>> | undefined;
	try {
		// Discard any picker catalog warmed by another child test, otherwise
		// the hat picker can bypass the deliberately pending metadata request.
		itemConstructionResource.retryCatalog();
		opened = await renderBrowserWorkspace(childrenFixture(), "Relationships", {
			deferItemMetadata: true,
		});
		const { page, model } = opened;
		await expect
			.element(page.getByText("Loading gift recommendations…"))
			.toBeVisible();
		// A gift-only query has no name matches while its taste table is pending.
		await page
			.getByRole("searchbox", { name: "Search villagers or gifts" })
			.fill("Amethyst");
		await expect
			.element(page.getByRole("region", { name: "Abigail relationship" }))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByText("No villagers match your search"))
			.not.toBeInTheDocument();
		pendingTastes.reject(new Error("Gift tastes unavailable"));
		await expect
			.element(page.getByText(/Gift search is unavailable/))
			.toBeVisible();
		await page.getByRole("tab", { name: "Children (2)" }).click();
		const card = page.getByRole("region", { name: "Juniper child" });
		const trigger = card.getByRole("button", { name: "Edit child" });
		await trigger.click();
		await expect
			.element(card.getByRole("textbox", { name: "New name for Juniper" }))
			.toHaveFocus();
		const hats = card.getByRole("combobox", { name: "Hat", exact: true });
		await expect.element(card.getByText("Loading hats…")).toBeVisible();
		const days = card.getByRole("spinbutton", { name: "Days old" });
		await days.fill("120");
		await hats.fill("Straw");
		metadata.reject(new Error("Item metadata unavailable"));
		await expect
			.element(card.getByText("The hat catalog could not be loaded."))
			.toBeVisible();
		await expect.element(hats).toHaveValue("Straw");
		await expect
			.element(page.getByText(/Game item data could not be loaded/))
			.toBeVisible();
		expect(
			model.atomBindings.registry.get(model.atomBindings.itemMetadata),
		).toBeUndefined();

		// Retry while the child editor stays mounted. Success must publish the
		// metadata for existing items as well as populate the replacement list.
		resource.mockRestore();
		tastesResource.mockRestore();
		await card.getByRole("button", { name: "Try again" }).click();
		await expect
			.element(page.getByText(/Game item data could not be loaded/))
			.not.toBeInTheDocument();
		await expect
			.poll(() =>
				model.atomBindings.registry.get(model.atomBindings.itemMetadata),
			)
			.toBe(testItemMetadata);
		await expect
			.element(card.getByText("The hat catalog could not be loaded."))
			.not.toBeInTheDocument();
		// Retry returns focus to the original, still-filtered input.
		await expect.element(hats).toHaveFocus();
		await expect.element(hats).toHaveValue("Straw");
		await expect.element(days).toHaveValue(120);
		const strawHat = page.getByRole("option", { name: /Straw Hat/ });
		await expect.element(strawHat).toBeVisible();
		await hats.fill("no matching hats");
		await expect.element(page.getByText("No hats found.")).toBeVisible();
		await hats.fill("Straw");
		await expect.element(strawHat).toBeVisible();
		await strawHat.click();
		await expect.element(hats).toHaveValue("Straw Hat");
		// The portrait is decorative and hidden from accessibility queries. Inspect
		// its metadata to verify that the replacement is previewed before Apply.
		await expect
			.poll(() =>
				card
					.element()
					.querySelector("[data-child-hat]")
					?.getAttribute("data-child-hat"),
			)
			.toBe("Straw Hat");
		expect(
			readChildren((await model.snapshot()).document, testItemMetadata)[0]?.hat
				.name,
		).not.toBe("Straw Hat");
		await card.getByRole("button", { name: "Apply child changes" }).click();
		await expect
			.poll(
				async () =>
					readChildren((await model.snapshot()).document, testItemMetadata)[0]
						?.hat.name,
			)
			.toBe("Straw Hat");
		expect((await model.snapshot()).entries).toHaveLength(1);
		await card.getByRole("button", { name: "Cancel changes" }).click();
		await expect.element(trigger).toHaveFocus();
		await model.commands.undo();
		expect(
			readChildren((await model.snapshot()).document, testItemMetadata)[0]?.hat
				.name,
		).not.toBe("Straw Hat");
		// Friendships stays mounted while editing children. Its gift art
		// should recover from the same metadata retry without a remount.
		await page.getByRole("tab", { name: "Friendships" }).click();
		await expect
			.element(
				page.getByRole("searchbox", { name: "Search villagers or gifts" }),
			)
			.toHaveValue("Amethyst");
		await expect
			.element(page.getByText(/Gift search is unavailable/))
			.not.toBeInTheDocument();
		await expect
			.element(page.getByRole("img", { name: "Amethyst" }).first())
			.toBeVisible();
		await expect
			.element(page.getByRole("region", { name: "Alex relationship" }))
			.not.toBeInTheDocument();
	} finally {
		metadata.resolve(testItemMetadata);
		pendingTastes.resolve(giftTastes);
		resource.mockRestore();
		tastesResource.mockRestore();
		await opened?.dispose();
	}
});

it("previews appearance and age privately, then applies the combined child edit once", async () => {
	const opened = await renderBrowserWorkspace(
		childrenFixture(),
		"Relationships",
	);
	try {
		const { page, model } = opened;
		await page.getByRole("tab", { name: "Children (2)" }).click();
		const card = page.getByRole("region", { name: "Juniper child" });
		await card.getByRole("button", { name: "Edit child" }).click();
		await card
			.getByRole("combobox", { name: "Gender", exact: true })
			.selectOptions("Male");
		await card
			.getByRole("combobox", { name: "Skin tone" })
			.selectOptions("light");
		await card
			.getByRole("combobox", { name: "Development stage" })
			.selectOptions("1");
		await expect
			.element(card.getByRole("spinbutton", { name: "Days old" }))
			.toHaveValue(13);
		await expect.element(card.getByText("Baby", { exact: true })).toBeVisible();
		await expect.element(card.getByText("13 days old")).toBeVisible();
		expect(
			readChildren((await model.snapshot()).document, testItemMetadata)[0],
		).toMatchObject({
			gender: "Female",
			daysOld: 64,
		});
		// An existing hat is removed only through the explicit draft selection.
		await card.getByRole("combobox", { name: "Hat", exact: true }).click();
		await page.getByRole("option", { name: /^No hat$/ }).click();
		await expect
			.poll(() => card.element().querySelector("[data-child-hat]"))
			.toBeNull();
		await expect
			.element(card.getByText("Unknown item"))
			.not.toBeInTheDocument();
		await card.getByRole("button", { name: "Apply child changes" }).click();
		await expect
			.poll(
				async () =>
					readChildren((await model.snapshot()).document, testItemMetadata)[0],
			)
			.toMatchObject({
				gender: "Male",
				darkSkinned: false,
				daysOld: 13,
				stage: 1,
				hat: { present: false },
			});
		expect((await model.snapshot()).entries).toHaveLength(1);
		await model.commands.undo();
		expect(
			readChildren((await model.snapshot()).document, testItemMetadata)[0],
		).toMatchObject({
			gender: "Female",
			darkSkinned: true,
			daysOld: 64,
			hat: { present: true },
		});
	} finally {
		await opened.dispose();
	}
});

it("retains a private rename draft across relationship tabs", async () => {
	const opened = await renderBrowserWorkspace(
		childrenFixture(),
		"Relationships",
	);
	try {
		const { page, model } = opened;
		await page.getByRole("tab", { name: "Children (2)" }).click();
		await page
			.getByRole("region", { name: "Juniper child" })
			.getByRole("button", { name: "Edit child" })
			.click();
		const input = page.getByRole("textbox", { name: "New name for Juniper" });
		await input.fill("Hazel");
		const original = input.element();
		await page.getByRole("tab", { name: "Friendships" }).click();
		await expect.element(original).not.toBeVisible();
		await page.getByRole("tab", { name: "Children (2)" }).click();
		// Node identity proves that tab changes preserve the mounted private draft.
		expect(input.element()).toBe(original);
		await expect.element(input).toHaveValue("Hazel");
		expect((await model.snapshot()).entries).toHaveLength(0);
	} finally {
		await opened.dispose();
	}
});

it("explains an empty Children tab without presenting rename controls", async () => {
	const opened = await renderBrowserWorkspace(editorFixture(), "Relationships");
	try {
		await opened.page.getByRole("tab", { name: "Children (0)" }).click();
		await expect
			.element(opened.page.getByText("No children in this save"))
			.toBeVisible();
		await expect
			.element(opened.page.getByRole("button", { name: "Edit child" }))
			.not.toBeInTheDocument();
	} finally {
		await opened.dispose();
	}
});

it("keeps typing private, applies one rename, and restores it with Undo/Redo", async () => {
	const opened = await renderBrowserWorkspace(
		childrenFixture(),
		"Relationships",
	);
	try {
		const { page, model } = opened;
		await page.getByRole("tab", { name: "Children (2)" }).click();
		await page
			.getByRole("region", { name: "Juniper child" })
			.getByRole("button", { name: "Edit child" })
			.click();
		const input = page.getByRole("textbox", { name: "New name for Juniper" });
		await input.fill("Hazel");
		const original = input.element();
		expect(
			readChildren((await model.snapshot()).document, testItemMetadata)[0]
				?.name,
		).toBe("Juniper");
		await page
			.getByRole("region", { name: "Juniper child" })
			.getByRole("button", { name: "Apply child changes" })
			.click();
		const renamed = page.getByRole("textbox", { name: "New name for Hazel" });
		await expect.element(renamed).toBeInTheDocument();
		expect(renamed.element()).toBe(original);
		expect((await model.snapshot()).entries).toHaveLength(1);
		await model.commands.undo();
		await expect.element(input).toBeInTheDocument();
		await model.commands.redo();
		await expect.element(renamed).toBeInTheDocument();

		// The history entry keeps the original name. The net row uses the
		// actual before and after documents, even following Undo and Redo.
		await page.getByRole("link", { name: "Review changes" }).click();
		await page.getByText("Edit history", { exact: true }).click();
		await expect
			.element(
				page
					.getByText("Rename child Juniper to Hazel", { exact: true })
					.first(),
			)
			.toBeVisible();
		await activeLanguage.activate("fr");
		await expect
			.element(
				page
					.getByText("Renommer l’enfant Juniper en Hazel", { exact: true })
					.first(),
			)
			.toBeVisible();
		await expect
			.element(
				page.getByRole("row", { name: /Nom de l’enfant.*Juniper.*Hazel/ }),
			)
			.toBeVisible();
	} finally {
		await activeLanguage.activate("en");
		await opened.dispose();
	}
});

it("retains a rejected name for correction and lets Cancel abandon the draft", async () => {
	const opened = await renderBrowserWorkspace(
		childrenFixture(),
		"Relationships",
	);
	try {
		const { page, model } = opened;
		await page.getByRole("tab", { name: "Children (2)" }).click();
		const card = page.getByRole("region", { name: "Juniper child" });
		await card.getByRole("button", { name: "Edit child" }).click();
		const input = card.getByRole("textbox", { name: "New name for Juniper" });
		await input.fill("Rowan");
		await card.getByRole("button", { name: "Apply child changes" }).click();
		await expect
			.element(card.getByRole("status"))
			.toMatchTextContent(/already identifies/);
		await expect.element(input).toHaveValue("Rowan");
		// A translated rejection belongs to the same dirty form and field.
		const original = input.element();
		await activeLanguage.activate("fr");
		const french = page.getByRole("region", { name: "Enfant : Juniper" });
		await expect.element(french.getByText(/Ce nom désigne déjà/)).toBeVisible();
		const translated = french.getByRole("textbox", {
			name: "Nouveau nom de Juniper",
		});
		expect(translated.element()).toBe(original);
		await expect.element(translated).toHaveValue("Rowan");
		await translated.fill("Noé");
		await expect
			.element(french.getByText(/Ce nom désigne déjà/))
			.not.toBeInTheDocument();
		// Query text and keyboard focus survive a live switch with the picker open.
		const hats = french.getByRole("combobox", { name: "Chapeau", exact: true });
		await hats.fill("Straw");
		await expect
			.element(page.getByRole("option", { name: /Straw Hat/ }))
			.toBeVisible();
		const picker = hats.element();
		await activeLanguage.activate("en");
		const restored = card.getByRole("combobox", { name: "Hat", exact: true });
		await expect.element(restored).toHaveValue("Straw");
		expect(restored.element()).toBe(picker);
		await expect.element(restored).toHaveFocus();
		await expect.element(input).toHaveValue("Noé");
		await input.click();
		expect((await model.snapshot()).entries).toHaveLength(0);
		await card.getByRole("button", { name: "Cancel changes" }).click();
		await card.getByRole("button", { name: "Edit child" }).click();
		await expect.element(input).toHaveValue("Juniper");
	} finally {
		await activeLanguage.activate("en");
		await opened.dispose();
	}
});

it("rejects a draft after another edit rather than refreshing its captured revision", async () => {
	const opened = await renderBrowserWorkspace(
		childrenFixture(),
		"Relationships",
	);
	try {
		const { page, model } = opened;
		await page.getByRole("tab", { name: "Children (2)" }).click();
		const first = page.getByRole("region", { name: "Juniper child" });
		const second = page.getByRole("region", { name: "Rowan child" });
		await first.getByRole("button", { name: "Edit child" }).click();
		await second.getByRole("button", { name: "Edit child" }).click();
		await first
			.getByRole("textbox", { name: "New name for Juniper" })
			.fill("Hazel");
		await second
			.getByRole("textbox", { name: "New name for Rowan" })
			.fill("Willow");
		const secondInput = second
			.getByRole("textbox", { name: "New name for Rowan" })
			.element();
		await second.getByRole("button", { name: "Apply child changes" }).click();
		// Observe queued publication before submitting the other captured draft.
		const renamed = page.getByRole("textbox", { name: "New name for Willow" });
		await expect.element(renamed).toBeInTheDocument();
		expect(renamed.element()).toBe(secondInput);
		await first.getByRole("button", { name: "Apply child changes" }).click();
		await expect.element(first.getByRole("status")).not.toBeEmptyDOMElement();
		expect(
			readChildren((await model.snapshot()).document, testItemMetadata).map(
				(child) => child.name,
			),
		).toEqual(["Juniper", "Willow"]);
		expect((await model.snapshot()).entries).toHaveLength(1);
	} finally {
		await opened.dispose();
	}
});
