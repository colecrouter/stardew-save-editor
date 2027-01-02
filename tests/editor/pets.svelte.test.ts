import { fireEvent, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import {
	petAppearanceKey,
	petAppearanceResource,
} from "../../src/lib/editor/pets/pet-appearance.ts";
import { readPets } from "../../src/lib/editor/pets/pet-data.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { requireInstance } from "../helpers/assertions.ts";
import { editorFixture } from "../helpers/fixtures/document.ts";
import { exportDocument, parser } from "../integration/helpers/codec.ts";
import { catId, dogId, fixturePet, withPets } from "./pet-fixtures.ts";
import { renderTestWorkspace } from "./workspace.ts";

it("groups pet name typing, keeps same-name pets distinct, and round-trips friendship", async () => {
	const opened = await renderTestWorkspace(withPets(editorFixture()), "Pets");
	const { page, model } = opened;
	try {
		const original = await model.snapshot();
		const name = requireInstance(
			page.getAllByRole("textbox", {
				name: "Name",
				hidden: false,
			})[0],
			HTMLInputElement,
		);
		name.focus();
		await fireEvent.input(name, { target: { value: "Mo" } });
		await fireEvent.input(name, { target: { value: "Mochi" } });
		await fireEvent.blur(name);
		const renamed = await model.snapshot();
		expect(renamed.entries).toHaveLength(1);
		expect(readPets(renamed.document)).toMatchObject([
			{ id: catId, name: "Mochi" },
			{ id: dogId, name: "Miso" },
		]);
		await model.commands.undo();
		await waitFor(() => expect(name.value).toBe("Miso"));
		expect((await model.snapshot()).document).toEqual(original.document);
		await model.commands.redo();
		await waitFor(() => expect(name.value).toBe("Mochi"));

		const dog = within(page.getByRole("region", { name: "Miso" }));
		const friendship = requireInstance(
			dog.getByRole("spinbutton", {
				name: "Friendship",
			}),
			HTMLInputElement,
		);
		friendship.focus();
		await fireEvent.input(friendship, { target: { value: "1000" } });
		await fireEvent.blur(friendship);
		const edited = await model.snapshot();
		expect(
			readPets(parser.parse(exportDocument(edited.document))),
		).toMatchObject([
			{ id: catId, friendship: 400 },
			{ id: dogId, friendship: 1000 },
		]);
		expect(edited.entries).toHaveLength(2);
		// Invalid input must surface accessible feedback without publishing data.
		friendship.focus();
		await fireEvent.input(friendship, { target: { value: "1001" } });
		await waitFor(() =>
			expect(friendship.getAttribute("aria-invalid")).toBe("true"),
		);
		expect(friendship.getAttribute("aria-describedby")).toBeTruthy();
		await fireEvent.blur(friendship);
		expect((await model.snapshot()).document).toEqual(edited.document);
		await fireEvent.click(page.getByRole("link", { name: "Review changes" }));
		await waitFor(() =>
			expect(page.getByRole("heading", { name: "Pets" })).toBeTruthy(),
		);
	} finally {
		await opened.dispose();
	}
});

it("disables a missing name while keeping independent pet fields editable", async () => {
	const document = withPets(editorFixture());
	const pet = fixturePet(document);
	delete pet.name;
	const opened = await renderTestWorkspace(document, "Pets");
	try {
		const before = await opened.model.snapshot();
		await opened.page.findAllByRole("combobox", { name: "Appearance" });
		const names = opened.page.getAllByRole("textbox", { name: "Name" });
		expect(requireInstance(names[0], HTMLInputElement).disabled).toBe(true);
		expect(requireInstance(names[1], HTMLInputElement).disabled).toBe(false);
		expect(
			requireInstance(
				opened.page.getAllByRole("combobox", {
					name: "Appearance",
				})[0],
				HTMLSelectElement,
			).disabled,
		).toBe(false);
		expect(
			opened.page.getAllByText("The saved name is unsupported.").length,
		).toBeGreaterThan(0);
		expect((await opened.model.snapshot()).document).toEqual(before.document);
	} finally {
		await opened.dispose();
	}
});

it("changes appearance for two same-name pets independently and restores a custom breed on Undo", async () => {
	const opened = await renderTestWorkspace(withPets(editorFixture()), "Pets");
	const { page, model } = opened;
	try {
		const original = await model.snapshot();
		const [cat, dog] = (
			await page.findAllByRole("combobox", { name: "Appearance" })
		).map((element) => requireInstance(element, HTMLSelectElement));
		if (!cat || !dog) throw new Error("Missing appearance selectors");
		expect(cat.value).toBe(petAppearanceKey("Cat", "0"));
		expect(dog.value).toBe(petAppearanceKey("Dog", "custom-breed"));
		expect(
			within(dog).getByRole("option", {
				name: "Custom (Dog — breed custom-breed)",
			}),
		).toBeTruthy();
		await fireEvent.change(dog, {
			target: { value: petAppearanceKey("Turtle", "1") },
		});
		await fireEvent.change(cat, {
			target: { value: petAppearanceKey("Dog", "4") },
		});
		const after = await model.snapshot();
		expect(after.entries).toHaveLength(2);
		expect(readPets(after.document)).toMatchObject([
			{ id: catId, type: "Dog", breed: "4" },
			{ id: dogId, type: "Turtle", breed: "1" },
		]);
		await waitFor(() =>
			expect(
				page.getByRole("img", {
					name: "Vanilla appearance: Turtle — breed 1",
				}),
			).toBeTruthy(),
		);
		await model.commands.undo();
		await model.commands.undo();
		await waitFor(() =>
			expect(dog.value).toBe(petAppearanceKey("Dog", "custom-breed")),
		);
		expect((await model.snapshot()).document).toEqual(original.document);
		expect(
			page.queryByRole("img", {
				name: "Vanilla appearance: Turtle — breed 1",
			}),
		).toBeNull();
	} finally {
		await opened.dispose();
	}
});

it("shows a missing appearance without implying the first vanilla choice is selected", async () => {
	const document = withPets(editorFixture());
	delete fixturePet(document).whichBreed;
	const opened = await renderTestWorkspace(document, "Pets");
	try {
		const selector = requireInstance(
			(await opened.page.findAllByRole("combobox", { name: "Appearance" }))[0],
			HTMLSelectElement,
		);
		expect(selector.disabled).toBe(true);
		expect(selector.selectedOptions[0]?.textContent).toBe(
			"Unreadable saved appearance",
		);
		expect(
			requireInstance(
				opened.page.getAllByRole("textbox", {
					name: "Name",
				})[0],
				HTMLInputElement,
			).disabled,
		).toBe(false);
	} finally {
		await opened.dispose();
	}
});

it("keeps saved pet fields available while breed choices and icons load", async () => {
	const catalog = await petAppearanceResource.promise;
	const pending = Promise.withResolvers<typeof catalog>();
	const request = vi
		.spyOn(petAppearanceResource, "promise", "get")
		.mockReturnValue(pending.promise);
	let opened: Awaited<ReturnType<typeof renderTestWorkspace>> | undefined;
	try {
		// Observe requests from the initial mount as well as tab navigation.
		opened = await renderTestWorkspace(withPets(editorFixture()));
		const { page } = opened;
		expect(request).not.toHaveBeenCalled();
		await fireEvent.click(page.getByRole("link", { name: "Pets" }));
		const [card] = await page.findAllByRole("region", { name: "Miso" });
		if (!card) throw new Error("Missing pet card");
		const pet = within(card);
		expect(pet.getByRole("status").textContent).toBe(
			"Loading pet appearances…",
		);
		expect(
			pet.getByRole("textbox", { name: "Name" }).hasAttribute("disabled"),
		).toBe(false);
		expect(
			pet
				.getByRole("spinbutton", { name: "Friendship" })
				.hasAttribute("disabled"),
		).toBe(false);
		expect(pet.queryByRole("combobox", { name: "Appearance" })).toBeNull();

		pending.resolve(catalog);
		expect(
			await pet.findByRole("combobox", { name: "Appearance" }),
		).toBeTruthy();
		const icon = await pet.findByRole("img", {
			name: "Vanilla appearance: Cat — breed 0",
		});
		// The fixture uses a different crop to confirm the icon uses the loaded table.
		expect(
			window.getComputedStyle(icon.querySelector(".sprite") ?? icon)
				.backgroundPosition,
		).toBe("-16px -16px");
	} finally {
		request.mockRestore();
		await opened?.dispose();
	}
});

it("translates an open pet edit without changing the saved appearance or clearing a rejection", async () => {
	const document = withPets(editorFixture());
	// A player can choose a name that also happens to be a game identifier.
	fixturePet(document).name = "Cat";
	const opened = await renderTestWorkspace(document, "Pets");
	const { page, model } = opened;
	try {
		const before = await model.snapshot();
		const dog = within(page.getByRole("region", { name: "Miso" }));
		const selector = requireInstance(
			await dog.findByRole("combobox", { name: "Appearance" }),
			HTMLSelectElement,
		);
		const friendship = requireInstance(
			dog.getByRole("spinbutton", { name: "Friendship" }),
			HTMLInputElement,
		);
		friendship.focus();
		await fireEvent.input(friendship, { target: { value: "1001" } });
		await dog.findByText("Choose a valid pet field value.");

		await activeLanguage.activate("fr");
		await dog.findByText("Choisissez une valeur valide pour cet animal.");
		expect(dog.getByRole("spinbutton", { name: "Amitié" })).toBe(friendship);
		expect(friendship.getAttribute("aria-invalid")).toBe("true");
		expect(dog.getByRole("combobox", { name: "Apparence" })).toBe(selector);
		expect(selector.value).toBe(petAppearanceKey("Dog", "custom-breed"));
		expect(selector.selectedOptions[0]?.textContent).toBe(
			"Personnalisée (Chien — race custom-breed)",
		);
		expect(
			within(page.getByRole("region", { name: "Cat" })).getByText(
				"Chat · Race 0 · Ferme",
			),
		).toBeTruthy();

		// Correcting to the original points should clear the error without a write.
		await fireEvent.input(friendship, { target: { value: "400" } });
		await fireEvent.blur(friendship);
		await waitFor(() =>
			expect(friendship.hasAttribute("aria-invalid")).toBe(false),
		);
		expect((await model.snapshot()).document).toEqual(before.document);
	} finally {
		await activeLanguage.activate("en");
		await opened.dispose();
	}
});
