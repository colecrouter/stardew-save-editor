import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

import { itemConstructionResource } from "../../src/lib/editor/inventory/item-construction.svelte.ts";
import { malformedFixture } from "../helpers/fixtures/document.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import { parser } from "../integration/helpers/codec.ts";
import { fullSaveXml } from "../integration/helpers/full-save.ts";
import { openTestEditorFromBytes } from "../integration/helpers/import-save.ts";
import BackpackHarness from "./BackpackHarness.svelte";

// Real full-save UI projections need a bounded integration budget on CI.
describe("backpack catalog workflow", () => {
	it("browses without writes, adds to the chosen empty slot, and follows add/remove through undo and redo", async () => {
		// Hold the picker read in this scenario only. Commands use the real
		// catalog once the picker is ready, and other tests can load it directly.
		const catalog = await itemConstructionResource.catalogPromise;
		const loading = Promise.withResolvers<typeof catalog>();
		const opened = await openTestEditorFromBytes(
			new TextEncoder().encode(fullSaveXml),
		);
		const page = render(BackpackHarness, { model: opened.model });
		const request = vi
			.spyOn(itemConstructionResource, "catalogPromise", "get")
			.mockReturnValue(loading.promise);
		try {
			const original = parser.parse(fullSaveXml);
			await fireEvent.click(
				page.getByRole("button", { name: "Slot 4: Empty" }),
			);
			expect(await page.findByText("Loading items…")).toBeTruthy();
			expect(
				page.queryByRole("searchbox", { name: "Search items" }),
			).toBeNull();
			expect(page.getByRole("button", { name: "Slot 4: Empty" })).toBeTruthy();
			loading.resolve(catalog);
			request.mockRestore();

			await fireEvent.input(
				await page.findByRole("searchbox", { name: "Search items" }),
				{ target: { value: "(O)388" } },
			);
			await fireEvent.click(
				page.getByRole("button", { name: "Preview Wood ((O)388)" }),
			);
			// Filtering and previewing must not allocate save identities or history.
			expect((await opened.model.snapshot()).document).toEqual(original);
			expect((await opened.model.snapshot()).entries).toHaveLength(0);
			await fireEvent.click(
				page.getByRole("button", { name: "Add to slot 4" }),
			);
			await waitFor(() =>
				expect(
					page.getByRole("region", { name: "Selected backpack item" }),
				).toBeTruthy(),
			);
			const expected = structuredClone(original);
			const wood = catalog.createCatalogItem("Wood");
			if (!wood) throw Error("Expected the Wood catalog entry");
			expected.SaveGame.player.items[3] = malformedFixture<never>(wood);
			expect((await opened.model.snapshot()).document).toEqual(expected);
			expect(
				page
					.getByRole("button", { name: "Slot 4: Wood" })
					.getAttribute("aria-pressed"),
			).toBe("true");
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(
					page.getByRole("region", { name: "Add backpack item" }),
				).toBeTruthy(),
			);
			expect((await opened.model.snapshot()).document).toEqual(original);
			await opened.model.commands.redo();
			await waitFor(() =>
				expect(page.getByRole("heading", { name: "Wood" })).toBeTruthy(),
			);
			await fireEvent.click(page.getByRole("button", { name: "Remove item" }));
			await waitFor(() =>
				expect(
					page.getByRole("region", { name: "Add backpack item" }),
				).toBeTruthy(),
			);
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(page.getByRole("heading", { name: "Wood" })).toBeTruthy(),
			);
			expect((await opened.model.snapshot()).document).toEqual(expected);
			// Codec roundtrips for added items live in backpack-lifecycle.test.ts.
			// This interaction owns selection lineage and exact Undo/Redo snapshots.
		} finally {
			loading.resolve(catalog);
			request.mockRestore();
			page.unmount();
			await opened.close();
		}
	});

	it("removes an opaque imported item and restores its complete data on undo", async () => {
		const original = parser.parse(fullSaveXml);
		original.SaveGame.player.items[3] = malformedFixture<never>({
			$type: "$unknown",
			$xmlType: { name: "ModdedItem", namespace: "" },
			itemId: "mod.example",
			name: "Opaque keepsake",
			stack: 7,
			custom: { "@_version": "2", nested: [{ value: 0 }, { value: false }] },
		});
		const opened = await openTestEditor(original);
		const page = render(BackpackHarness, { model: opened.model });
		try {
			const before = (await opened.model.snapshot()).document;
			await fireEvent.click(
				page.getByRole("button", { name: "Slot 4: Opaque keepsake" }),
			);
			const selected = within(
				page.getByRole("region", { name: "Selected backpack item" }),
			);
			expect(selected.queryByRole("spinbutton")).toBeNull();
			await fireEvent.click(
				selected.getByRole("button", { name: "Remove item" }),
			);
			await waitFor(() =>
				expect(
					page.getByRole("region", { name: "Add backpack item" }),
				).toBeTruthy(),
			);
			await opened.model.commands.undo();
			await waitFor(() =>
				expect(
					page.getByRole("heading", { name: "Opaque keepsake" }),
				).toBeTruthy(),
			);
			expect((await opened.model.snapshot()).document).toEqual(before);
		} finally {
			page.unmount();
			await opened.close();
		}
	});
});
