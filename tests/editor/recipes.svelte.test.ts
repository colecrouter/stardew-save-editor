import { fireEvent, waitFor } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { itemDescriptionsResource } from "../../src/lib/editor/inventory/item-descriptions.ts";
import { readRecipes } from "../../src/lib/editor/progress/recipe-operations.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { renderTestWorkspace } from "./workspace.ts";

async function openRecipes() {
	// Recipe controls need two farmers and their dictionaries, not a full world.
	const document = editorFixture();
	const host = document.SaveGame.player;
	Object.assign(host, {
		cookingRecipes: [{ key: "Fried Egg", value: 77 }],
		recipesCooked: [{ key: "194", value: 5 }],
		craftingRecipes: [{ key: "Torch", value: 7 }],
	});
	const guest = structuredClone(host);
	guest.UniqueMultiplayerID = 2n;
	guest.name = "Guest";
	Object.assign(guest, {
		recipesCooked: [{ key: "194", value: 17 }],
	});
	document.SaveGame.farmhands = [guest];
	const opened = await renderTestWorkspace(document, "Recipes");
	return { ...opened, hostId: String(host.UniqueMultiplayerID) };
}

// Submit both keystrokes and selection before draining: queued edits must keep
// their captured owner even while the shared selector moves to another farmer.
it("groups cooked counts and preserves the edited farmer through selection", async () => {
	// Hold descriptions before mounting. Releasing them mid-edit checks that
	// the same input survives the change from loading to ready.
	const catalog = await itemDescriptionsResource.promise;
	const descriptions = Promise.withResolvers<typeof catalog>();
	const request = vi
		.spyOn(itemDescriptionsResource, "promise", "get")
		.mockReturnValue(descriptions.promise);
	let opened: Awaited<ReturnType<typeof openRecipes>> | undefined;
	try {
		opened = await openRecipes();
		const { page, model, hostId } = opened;
		const count = page.getByRole("spinbutton", { name: "Fried Egg cooked" });
		expect(requireInstance(count, HTMLInputElement).value).toBe("5");
		await fireEvent.focus(count);
		const description = page.getByRole("region", {
			name: "Fried Egg description",
		});
		expect(description.textContent?.trim()).toBe("Loading description…");
		await fireEvent.input(count, { target: { value: "6" } });
		descriptions.resolve(catalog);
		request.mockRestore();
		expect(
			await page.findByText("Fixture fried egg description."),
		).toBeTruthy();
		expect(page.getByRole("spinbutton", { name: "Fried Egg cooked" })).toBe(
			count,
		);
		await fireEvent.input(count, { target: { value: "66" } });
		await fireEvent.change(page.getByRole("combobox", { name: "Farmer" }), {
			target: { value: "2" },
		});
		const snapshot = await model.snapshot();
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("spinbutton", {
						name: "Fried Egg cooked",
					}),
					HTMLInputElement,
				).value,
			).toBe("17"),
		);
		expect(snapshot.entries).toHaveLength(1);
		expect(
			readRecipes(snapshot.document)
				.find((owner) => owner.farmerId === hostId)
				?.cooking.find((row) => row.name === "Fried Egg")?.count,
		).toBe(66);
		await model.commands.undo();
		const after = readRecipes((await model.snapshot()).document);
		expect(
			after
				.find((owner) => owner.farmerId === hostId)
				?.cooking.find((row) => row.name === "Fried Egg")?.count,
		).toBe(5);
		expect(
			after
				.find((owner) => owner.farmerId === "2")
				?.cooking.find((row) => row.name === "Fried Egg")?.count,
		).toBe(17);
	} finally {
		descriptions.resolve(catalog);
		request.mockRestore();
		await opened?.dispose();
	}
});

// Cooking history is independent of knowledge; crafting stores the count with
// knowledge, so its explicit removal explains and confirms the coordinated loss.
it("forgets cooking without losing cooked progress and confirms crafting removal", async () => {
	const opened = await openRecipes();
	const { page, model } = opened;
	try {
		await fireEvent.click(
			page.getByRole("button", { name: /^Forget Fried Egg$/ }),
		);
		await model.snapshot();
		await waitFor(() =>
			expect(
				page.getByRole("button", { name: /^Learn Fried Egg$/ }),
			).toBeTruthy(),
		);
		expect(
			requireInstance(
				page.getByRole("spinbutton", {
					name: "Fried Egg cooked",
				}),
				HTMLInputElement,
			).value,
		).toBe("5");
		// Zero does not clear the game's recorded-cooking flag. The explicit
		// reset must remain available and remove that zero-valued entry.
		const cooked = page.getByRole("spinbutton", { name: "Fried Egg cooked" });
		await fireEvent.focus(cooked);
		await fireEvent.input(cooked, { target: { value: "0" } });
		await fireEvent.blur(cooked);
		await model.edits.endActive();
		await model.snapshot();
		expect(page.getByText("Recorded as cooked")).toBeTruthy();
		expect(
			requireInstance(
				page.getByRole("button", {
					name: /^Reset Fried Egg count$/,
				}),
				HTMLButtonElement,
			).disabled,
		).toBe(false);
		const resetDialog = page
			.getByRole("heading", {
				name: "Reset Fried Egg cooking progress?",
				hidden: true,
			})
			.closest("dialog");
		if (!resetDialog) throw new Error("Missing cooking reset confirmation");
		resetDialog.showModal = () => {
			resetDialog.open = true;
		};
		resetDialog.close = () => {
			resetDialog.open = false;
		};
		await fireEvent.click(
			page.getByRole("button", { name: /^Reset Fried Egg count$/ }),
		);
		const resetForm = resetDialog.querySelector("form");
		if (!resetForm) throw new Error("Missing cooking reset form");
		await fireEvent.submit(resetForm);
		await model.snapshot();
		await waitFor(() =>
			expect(
				requireInstance(
					page.getByRole("spinbutton", {
						name: "Fried Egg cooked",
					}),
					HTMLInputElement,
				).value,
			).toBe("0"),
		);
		expect(
			readRecipes((await model.snapshot()).document)
				.find((owner) => owner.farmerId === opened.hostId)
				?.cooking.find((row) => row.name === "Fried Egg")?.hasCookedEntry,
		).toBe(false);
		await model.commands.undo();
		expect(
			readRecipes((await model.snapshot()).document)
				.find((owner) => owner.farmerId === opened.hostId)
				?.cooking.find((row) => row.name === "Fried Egg"),
		).toMatchObject({ count: 0, hasCookedEntry: true });
		await model.commands.undo();
		// Each tab remembers its own search when the other editor is active.
		const recipeSearch = () =>
			requireInstance(
				page.getByRole("searchbox", { name: "Search recipes" }),
				HTMLInputElement,
			);
		await fireEvent.input(recipeSearch(), { target: { value: "Fried Egg" } });
		await fireEvent.click(page.getByRole("tab", { name: "Crafting" }));
		// Chest and Tuna share ID 130. The crafting output must select the
		// big-craftable description while leaving the recipe title intact.
		const search = recipeSearch();
		expect(search.value).toBe("");
		await fireEvent.input(search, { target: { value: "Chest" } });
		const chestDescription = page.getByRole("region", {
			name: "Chest description",
		});
		await waitFor(() =>
			expect(chestDescription.textContent?.trim()).toBe(
				"Fixture chest description.",
			),
		);
		await fireEvent.input(search, { target: { value: "" } });
		const before = await model.snapshot();
		const dialog = page
			.getByRole("heading", { name: "Forget Torch?", hidden: true })
			.closest("dialog");
		if (!dialog) throw new Error("Missing crafting confirmation");
		dialog.showModal = () => {
			dialog.open = true;
		};
		dialog.close = () => {
			dialog.open = false;
		};
		await fireEvent.click(page.getByRole("button", { name: /^Forget Torch$/ }));
		expect(dialog.open).toBe(true);
		expect((await model.snapshot()).document).toEqual(before.document);
		const form = dialog.querySelector("form");
		if (!form) throw new Error("Missing confirmation form");
		await fireEvent.submit(form);
		await model.snapshot();
		await waitFor(() =>
			expect(page.getByRole("button", { name: /^Learn Torch$/ })).toBeTruthy(),
		);
		expect(
			requireInstance(
				page.getByRole("spinbutton", {
					name: "Torch crafted items",
				}),
				HTMLInputElement,
			).disabled,
		).toBe(true);
		await model.commands.undo();
		expect((await model.snapshot()).document).toEqual(before.document);
		await fireEvent.click(page.getByRole("tab", { name: "Cooking" }));
		expect(recipeSearch().value).toBe("Fried Egg");
		expect(
			requireInstance(
				page.getByRole("spinbutton", {
					name: "Fried Egg cooked",
				}),
				HTMLInputElement,
			).value,
		).toBe("5");
	} finally {
		await opened.dispose();
	}
});
