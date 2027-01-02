import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { Atom } from "effect/reactivity";
import { expect, it } from "vitest";

import { readChests } from "../../src/lib/editor/inventory/inventory-views";
import type { Item } from "../../src/lib/editor/session/domain.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { createCatalogItem } from "../helpers/item-catalog.ts";
import { testItemMetadata } from "../helpers/item-metadata.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import StorageHarness from "./StorageHarness.svelte";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

function storageFixture(secondLocation?: string) {
	const document = editorFixture();
	const item = (name: string) => {
		const value = createCatalogItem(name);
		if (!value) throw new Error("Missing fixture item");
		return value;
	};
	// Keep both chests on the farm unless the test needs a second location.
	// The editor takes ownership when it opens the fixture.
	const chest = (name: string, items: Item[]) => ({
		$type: "StardewValley.Objects.Chest" as const,
		playerChest: true,
		name,
		itemId: "130",
		specialChestType: "None",
		items,
	});
	const locations = document.SaveGame.locations;
	if (!Array.isArray(locations)) throw new Error("Missing fixture locations");
	const farm = locations.find(
		(value: unknown) =>
			value !== null &&
			typeof value === "object" &&
			"name" in value &&
			value.name === "Farm",
	);
	if (!farm || typeof farm !== "object")
		throw new Error("Missing fixture farm");
	const objects = [
		chest("Apple Storage", [item("Parsnip"), item("Wood")]),
		chest("Berry Storage", [item("Parsnip")]),
	].map((value, index) => ({ key: { X: index, Y: 0 }, value }));
	if (secondLocation !== undefined) {
		locations.push({
			$type: "StardewValley.GameLocation",
			name: "Beach",
			uniqueName: secondLocation,
			objects: objects.splice(1),
		});
	}
	Object.assign(farm, { objects });
	return document;
}

it("keeps a French item search and the selected batch when switching to English", async () => {
	const opened = await openTestEditor(storageFixture());
	const page = render(StorageHarness, { model: opened.model });
	try {
		await activeLanguage.activate("fr");
		const search = await page.findByRole("searchbox", {
			name: "Rechercher un objet stocké",
		});
		// Wait for the game's names before typing. Only the generated location
		// prefix changes. The saved chest name remains intact.
		const wood = await page.findByRole("button", {
			name: /Emplacement 2.*Bois/,
		});
		await fireEvent.input(search, { target: { value: "Bois" } });
		await page.findByText("1 objet visible");
		expect(
			await page.findByRole("heading", { name: /Ferme - Apple Storage/ }),
		).toBeTruthy();
		await fireEvent.click(
			page.getByRole("checkbox", { name: "Sélectionner plusieurs objets" }),
		);
		await fireEvent.click(wood);
		await page.findByText("1 objet sélectionné");
		await activeLanguage.activate("en");
		await page.findByText("1 selected");
		expect(page.getByRole("searchbox", { name: "Search stored items" })).toBe(
			search,
		);
		expect(
			page.getByRole("button", { name: "Slot 2: Wood", pressed: true }),
		).toBe(wood);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});

it("searches across chests, picks eligible items and changes quality with one Undo", async () => {
	const document = storageFixture();
	const opened = await openTestEditor(document),
		page = render(StorageHarness, { model: opened.model });
	try {
		await fireEvent.input(
			await page.findByRole("searchbox", { name: "Search stored items" }),
			{
				target: { value: "Parsnip" },
			},
		);
		expect(
			page.getAllByRole("button", { name: "Slot 1: Parsnip" }),
		).toHaveLength(2);
		await fireEvent.click(
			page.getByRole("checkbox", { name: "Select multiple items" }),
		);
		for (const control of page.getAllByRole("button", {
			name: "Slot 1: Parsnip",
		}))
			await fireEvent.click(control);
		expect(page.getByText("2 selected")).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Gold" }));
		await waitFor(async () =>
			expect(
				readChests(await opened.model.snapshot(), testItemMetadata)
					.filter(
						(owner) =>
							owner.name.includes("Apple Storage") ||
							owner.name.includes("Berry Storage"),
					)
					.map((owner) => owner.slots[0]?.quality),
			).toEqual([2, 2]),
		);
		expect((await opened.model.snapshot()).entries).toHaveLength(1);
		await opened.model.commands.undo();
		await waitFor(async () =>
			expect(
				readChests(await opened.model.snapshot(), testItemMetadata)
					.filter(
						(owner) =>
							owner.name.includes("Apple Storage") ||
							owner.name.includes("Berry Storage"),
					)
					.map((owner) => owner.slots[0]?.quality),
			).toEqual([0, 0]),
		);
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search stored items" }),
			{
				target: { value: "Wood" },
			},
		);
		expect(page.queryByText("2 selected")).toBeNull();
		expect(page.getAllByRole("button", { name: "Organize" })).toHaveLength(1);
		// A mixed selection must not leave the deselected item's inspector active.
		await fireEvent.click(page.getByRole("button", { name: "Slot 2: Wood" }));
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search stored items" }),
			{
				target: { value: "" },
			},
		);
		const parsnip = page.getAllByRole("button", {
			name: "Slot 1: Parsnip",
		})[0];
		if (!parsnip) throw new Error("Missing selection fixture");
		await fireEvent.click(parsnip);
		await fireEvent.click(parsnip);
		expect(
			page
				.getByRole("button", { name: "Slot 2: Wood" })
				.getAttribute("aria-pressed"),
		).toBe("true");
		expect(
			page.queryByRole("region", { name: "Selected chest item" }),
		).toBeNull();
		await fireEvent.click(
			page.getByRole("checkbox", { name: "Select multiple items" }),
		);
		await fireEvent.click(
			page.getByRole("button", { name: "Clear selection" }),
		);
		expect(
			page.getByRole("region", { name: "Selected chest item" }),
		).toBeTruthy();
		expect(page.getByRole("heading", { name: "Wood" })).toBeTruthy();

		// A filter that discards the selected item also removes it as the seed
		// of a later batch, even after clearing the search.
		const search = page.getByRole("searchbox", { name: "Search stored items" });
		await fireEvent.click(
			page.getByRole("checkbox", { name: "Select multiple items" }),
		);
		await fireEvent.click(page.getByRole("button", { name: "Slot 2: Wood" }));
		await fireEvent.input(search, { target: { value: "Parsnip" } });
		await fireEvent.input(search, { target: { value: "" } });
		await fireEvent.click(parsnip);
		expect(page.getByText("1 selected")).toBeTruthy();
		expect(
			page.getByRole("button", { name: "Slot 2: Wood", pressed: false }),
		).toBeTruthy();

		// An empty target still accepts drops, but clicking it in batch mode
		// should leave the picked items and the single-item picker alone.
		const empty = page.getAllByRole("button", { name: "Slot 3: Empty" })[0];
		if (!empty) throw new Error("Missing empty batch target");
		await fireEvent.click(empty);
		expect(page.getByText("1 selected")).toBeTruthy();
		expect(page.queryByRole("region", { name: "Add chest item" })).toBeNull();

		// Clearing an active batch also clears its last item as a possible
		// seed. A later click must create a batch containing just that item.
		await fireEvent.click(
			page.getByRole("button", { name: "Clear selection" }),
		);
		await fireEvent.click(page.getByRole("button", { name: "Slot 2: Wood" }));
		expect(page.getByText("1 selected")).toBeTruthy();
		expect(parsnip.getAttribute("aria-pressed")).toBe("false");

		// Check the notice emitted by each Storage button.
		const { registry, notice } = opened.model.atomBindings;
		await fireEvent.input(
			page.getByRole("searchbox", { name: "Search stored items" }),
			{
				target: { value: "Wood" },
			},
		);
		await fireEvent.click(page.getByRole("button", { name: "Organize" }));
		await waitFor(() =>
			expect(registry.get(notice).at(-1)?.message).toMatch(
				/Organized .*Apple Storage/,
			),
		);
		await fireEvent.click(
			page.getByRole("button", { name: "Organize all storage" }),
		);
		await waitFor(() =>
			expect(registry.get(notice).at(-1)?.message).toBe(
				"Organized all supported storage.",
			),
		);
		// Undo can remove the currently picked item entirely. Redo should
		// restore its record without restoring its membership in a batch.
		await fireEvent.click(
			page.getByRole("checkbox", { name: "Select multiple items" }),
		);
		await fireEvent.input(search, { target: { value: "Wood" } });
		await fireEvent.click(page.getByRole("button", { name: "Slot 3: Empty" }));
		await fireEvent.input(
			await page.findByRole("searchbox", { name: "Search items" }),
			{ target: { value: "Potato" } },
		);
		await fireEvent.click(page.getByRole("button", { name: "Add to slot 3" }));
		const potato = await page.findByRole("button", { name: "Slot 3: Potato" });
		await fireEvent.input(search, { target: { value: "" } });
		await fireEvent.click(
			page.getByRole("checkbox", { name: "Select multiple items" }),
		);
		await fireEvent.click(potato);
		expect(page.getByText("1 selected")).toBeTruthy();

		await opened.model.commands.undo();
		await waitFor(() =>
			expect(page.queryByRole("button", { name: "Slot 3: Potato" })).toBeNull(),
		);
		await opened.model.commands.redo();
		await page.findByRole("button", { name: "Slot 3: Potato", pressed: false });
		await fireEvent.click(
			page.getByRole("button", { name: /Slot [12]: Wood/ }),
		);
		expect(page.getByText("1 selected")).toBeTruthy();

		// A save edit can rename the location without changing the chest or item
		// identity. Drop the old filter while keeping the selected batch visible.
		const location = requireInstance(
			page.getByRole("combobox", { name: "Location" }),
			HTMLSelectElement,
		);
		const farmOption = requireInstance(
			page.getByRole("option", { name: "Farm" }),
			HTMLOptionElement,
		);
		await fireEvent.change(location, { target: { value: farmOption.value } });
		expect(location.selectedOptions[0]).toBe(farmOption);
		// Drive the published view directly so this component test can model a
		// building rename without bypassing the save's inventory write authority.
		const bindings = opened.model.atomBindings;
		const originalView = registry.get(bindings.view);
		if (!originalView) throw new Error("Missing fixture editor view");
		const publishedView = Atom.make<typeof originalView | undefined>(
			originalView,
		);
		await page.rerender({
			model: {
				...opened.model,
				atomBindings: { ...bindings, view: publishedView },
			},
		});
		registry.set(publishedView, {
			...originalView,
			chests: originalView.chests.map((owner) => ({
				...owner,
				...(owner.address && {
					address: { ...owner.address, parts: [{ custom: "Renamed Farm" }] },
				}),
			})),
		});
		await page.findByRole("option", { name: "Renamed Farm" });
		expect(location.value).toBe("");
		expect(page.getByText("1 selected")).toBeTruthy();
		registry.set(publishedView, originalView);
		await page.findByRole("option", { name: "Farm" });
		expect(location.value).toBe("");
	} finally {
		page.unmount();
		await opened.close();
	}
});

it("translates a stored item move without rewriting custom chest or location names", async () => {
	// A saved unique name can contain a separator and a vanilla location ID.
	// Both halves must stay literal in Review, history and Undo.
	const opened = await openTestEditor(storageFixture("Beach / Supplies"));
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		const [source, target] = readChests(
			await opened.model.snapshot(),
			testItemMetadata,
		);
		if (!source || !target) throw new Error("Expected two storage containers");
		// Move the wood into an empty slot. Both chests remain in the save,
		// so Review should compare the two positions for this same item.
		await opened.model.commands.execute([
			{
				type: "item-move",
				ownerId: source.ownerId,
				slot: 1,
				toOwnerId: target.ownerId,
				toSlot: 2,
			},
		]);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const heading = await page.findByText(
			/Move item from Farm - Apple Storage.*Beach \/ Supplies - Berry Storage/,
			{ selector: "strong" },
		);
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(heading.textContent).toMatch(
				/Déplacement d’un objet de Ferme - Apple Storage.*Beach \/ Supplies - Berry Storage/,
			),
		);
		await page.findByRole("cell", {
			name: "Ferme - Apple Storage (0, 0) · Emplacement 2",
		});
		await page.findByRole("cell", {
			name: "Beach / Supplies - Berry Storage (1, 0) · Emplacement 3",
		});
		// The notice uses the recorded move, even though the item is back
		// in its original chest by the time the message appears.
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(
			/Modification annulée.*Ferme - Apple Storage.*Beach \/ Supplies - Berry Storage/,
		);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
