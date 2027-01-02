import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import { page as browser } from "vitest/browser";

import { inspectBuildings } from "../../src/lib/editor/farm/building-data";
import { buildingGuidanceResource } from "../../src/lib/editor/farm/building-guidance.ts";
import { farmAnimalsResource } from "../../src/lib/editor/farm/farm-animals.ts";
import { itemConstructionResource } from "../../src/lib/editor/inventory/item-construction.svelte.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { BARN_ID, COOP_ANIMALS, COOP_ID } from "../helpers/animalBuildings";
import { requireInstance } from "../helpers/assertions.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import { animalBuildingSaveXml } from "../integration/helpers/animal-building-save.ts";
import { parser } from "../integration/helpers/codec.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

// Exercise real field lifetimes and discrete transactions through the workspace,
// rather than reproducing the domain implementation in a component mock.
it("groups animal typing, edits outside residents and applies upgrade/adoption with Undo", async () => {
	// Make guidance and construction independently pending so the resident
	// fields and the tier draft can be exercised at each readiness boundary.
	const [guidanceData, defaults] = await Promise.all([
		buildingGuidanceResource.promise,
		itemConstructionResource.indoorItemsPromise,
	]);
	const opened = await openTestEditor(parser.parse(animalBuildingSaveXml()));
	const page = render(WorkspaceHarness, { model: opened.model });
	const guidance = Promise.withResolvers<typeof guidanceData>();
	const construction = Promise.withResolvers<typeof defaults>();
	const guidanceRequest = vi
		.spyOn(buildingGuidanceResource, "promise", "get")
		.mockReturnValue(guidance.promise);
	const constructionRequest = vi
		.spyOn(itemConstructionResource, "indoorItemsPromise", "get")
		.mockReturnValue(construction.promise);
	try {
		await fireEvent.click(
			page.getByRole("link", { name: "Buildings & animals" }),
		);
		const nav = await page.findByRole("navigation", { name: "Buildings" });
		await fireEvent.click(within(nav).getByRole("button", { name: /^Coop / }));
		const card = within(page.getByRole("article", { name: "Clucky animal" }));
		const input = requireInstance(
			card.getByRole("textbox", {
				name: "Name",
			}),
			HTMLInputElement,
		);
		await page.findByText("Loading building guidance…");
		expect(input.disabled).toBe(false);
		guidance.resolve(guidanceData);
		guidanceRequest.mockRestore();
		await page.findByRole("complementary", {
			name: "In-game construction cost",
		});
		expect(card.getByRole("textbox", { name: "Name" })).toBe(input);

		input.focus();
		await fireEvent.input(input, { target: { value: "P" } });
		await fireEvent.input(input, { target: { value: "Poppy" } });
		input.blur();
		await waitFor(async () => {
			expect((await opened.model.snapshot()).entries).toHaveLength(1);
			expect(
				inspectBuildings((await opened.model.snapshot()).document).animals.find(
					(row) => row.id === COOP_ANIMALS.clucky,
				)?.raw?.name,
			).toBe("Poppy");
		});
		await opened.model.commands.undo();
		await waitFor(() => expect(input.value).toBe("Clucky"));
		const outside = within(
			page.getByRole("article", { name: "Wanderer animal" }),
		);
		expect(outside.getByText(/Outside/)).toBeTruthy();
		const happiness = requireInstance(
			outside.getByRole("spinbutton", {
				name: "Happiness",
			}),
			HTMLInputElement,
		);
		happiness.focus();
		await fireEvent.input(happiness, { target: { value: "250" } });
		happiness.blur();
		await waitFor(async () =>
			expect(
				inspectBuildings((await opened.model.snapshot()).document).animals.find(
					(row) => row.id === COOP_ANIMALS.wanderer,
				)?.raw?.happiness,
			).toBe(250),
		);
		await fireEvent.change(
			page.getByRole("combobox", { name: "Building tier" }),
			{
				target: { value: "Big Coop" },
			},
		);
		// Selecting a tier is a consequence draft: it must not change the save until Apply.
		expect(
			inspectBuildings((await opened.model.snapshot()).document).buildings.find(
				(row) => row.id === COOP_ID,
			)?.raw.buildingType,
		).toBe("Coop");
		const applyTier = () =>
			requireInstance(
				page.getByRole("button", { name: "Apply tier" }),
				HTMLButtonElement,
			);
		expect(page.getByText("Loading building item defaults…")).toBeTruthy();
		expect(applyTier().disabled).toBe(true);
		expect(happiness.disabled).toBe(false);
		construction.resolve(defaults);
		constructionRequest.mockRestore();
		// Read the Apply control again when the await block renders its ready branch.
		await waitFor(() => expect(applyTier().disabled).toBe(false));
		await fireEvent.click(applyTier());
		await waitFor(() =>
			expect(page.getByRole("heading", { name: "Big Coop" })).toBeTruthy(),
		);
		await fireEvent.click(page.getByText("Adopt an animal", { exact: true }));
		const adoption = within(
			await page.findByRole("form", { name: "Adopt an animal" }),
		);
		await fireEvent.change(
			adoption.getByRole("combobox", { name: "Animal type" }),
			{
				target: { value: "Duck" },
			},
		);
		await fireEvent.input(
			adoption.getByRole("textbox", { name: "New animal name" }),
			{
				target: { value: "Puddles" },
			},
		);
		await fireEvent.click(
			adoption.getByRole("button", { name: "Adopt animal" }),
		);
		await page.findByRole("article", { name: "Puddles animal" });
		await opened.model.commands.undo();
		await waitFor(() =>
			expect(
				page.queryByRole("article", { name: "Puddles animal" }),
			).toBeNull(),
		);
		await opened.model.commands.redo();
		await page.findByRole("article", { name: "Puddles animal" });
		// Reopen the edited building after navigation remounts the roster.
		await fireEvent.click(page.getByRole("link", { name: "Farm settings" }));
		await fireEvent.click(
			page.getByRole("link", { name: "Buildings & animals" }),
		);
		const reopenedNav = await page.findByRole("navigation", {
			name: "Buildings",
		});
		await fireEvent.click(
			within(reopenedNav).getByRole("button", { name: /^Big Coop / }),
		);
		expect(page.getByRole("heading", { name: "Big Coop" })).toBeTruthy();
	} finally {
		guidance.resolve(guidanceData);
		guidanceRequest.mockRestore();
		construction.resolve(defaults);
		constructionRequest.mockRestore();
		page.unmount();
		await opened.close();
	}
});

it("keeps resident and tier controls available while the adoption catalog loads", async () => {
	const animals = await farmAnimalsResource.promise;
	const pendingAnimals = Promise.withResolvers<typeof animals>();
	const animalRequest = vi
		.spyOn(farmAnimalsResource, "promise", "get")
		.mockReturnValue(pendingAnimals.promise);
	const opened = await openTestEditor(parser.parse(animalBuildingSaveXml()));
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		expect(animalRequest).not.toHaveBeenCalled();
		await fireEvent.click(
			page.getByRole("link", { name: "Buildings & animals" }),
		);
		const nav = await page.findByRole("navigation", { name: "Buildings" });
		await fireEvent.click(within(nav).getByRole("button", { name: /^Coop / }));
		await fireEvent.click(page.getByText("Adopt an animal", { exact: true }));

		expect(await page.findByText("Loading animal types…")).toBeTruthy();
		const card = within(page.getByRole("article", { name: "Clucky animal" }));
		expect(
			card.getByRole("textbox", { name: "Name" }).hasAttribute("disabled"),
		).toBe(false);
		expect(page.getByRole("combobox", { name: "Building tier" })).toBeTruthy();

		pendingAnimals.resolve(animals);
		const chooser = await page.findByRole("combobox", { name: "Animal type" });
		expect(
			within(chooser)
				.getByRole("option", { name: /Duck/ })
				.hasAttribute("disabled"),
		).toBe(true);
	} finally {
		animalRequest.mockRestore();
		pendingAnimals.resolve(animals);
		page.unmount();
		await opened.close();
	}
});

it("keeps a rejected animal edit and tier draft on the same controls across languages", async () => {
	const opened = await openTestEditor(parser.parse(animalBuildingSaveXml()));
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(
			page.getByRole("link", { name: "Buildings & animals" }),
		);
		const nav = await page.findByRole("navigation", { name: "Buildings" });
		await fireEvent.click(within(nav).getByRole("button", { name: /^Coop / }));
		const tier = requireInstance(
			page.getByRole("combobox", { name: "Building tier" }),
			HTMLSelectElement,
		);
		await fireEvent.change(tier, { target: { value: "Big Coop" } });
		const card = within(page.getByRole("article", { name: "Clucky animal" }));
		const name = requireInstance(
			card.getByRole("textbox", { name: "Name" }),
			HTMLInputElement,
		);
		name.focus();
		await fireEvent.input(name, { target: { value: " " } });
		await card.findByText("The animal needs a name.");

		// Neither the rejected name nor the pending tier is a committed edit.
		await activeLanguage.activate("fr");
		await card.findByText("Donnez un nom à l’animal.");
		expect(card.getByRole("textbox", { name: "Nom" })).toBe(name);
		expect(name.getAttribute("aria-invalid")).toBe("true");
		expect(page.getByRole("combobox", { name: "Niveau du bâtiment" })).toBe(
			tier,
		);
		// Translated tier labels must keep canonical building type keys as values.
		const bigCoop = requireInstance(
			within(tier).getByRole("option", { name: "Grand poulailler" }),
			HTMLOptionElement,
		);
		expect(bigCoop.value).toBe("Big Coop");
		expect(tier.value).toBe("Big Coop");
		await page.findByRole("heading", { name: "Poulailler" });
		await card.findByText("Poulet blanc");
		await page.findByText("Abrite quatre poules.");
		await waitFor(() =>
			expect(
				page.container.querySelector('[aria-label="300 Bois"]'),
			).toBeTruthy(),
		);
		expect((await opened.model.snapshot()).entries).toHaveLength(0);

		// Applying the selected French tier writes the canonical Big Coop type.
		const applyTier = requireInstance(
			page.getByRole("button", { name: "Appliquer le niveau" }),
			HTMLButtonElement,
		);
		await waitFor(() => expect(applyTier.disabled).toBe(false));
		await fireEvent.click(applyTier);
		await waitFor(async () => {
			const snapshot = await opened.model.snapshot();
			expect(snapshot.entries).toHaveLength(1);
			expect(
				inspectBuildings(snapshot.document).buildings.find(
					(row) => row.id === COOP_ID,
				)?.raw.buildingType,
			).toBe("Big Coop");
		});
		await page.findByRole("heading", { name: "Grand poulailler" });

		// Correcting the name clears feedback. Gender choices still send the
		// original game enum and only the committed edits enter history.
		await fireEvent.input(name, { target: { value: "Pivoine" } });
		name.blur();
		await waitFor(() => expect(name.hasAttribute("aria-invalid")).toBe(false));
		const gender = card.getByRole("combobox", { name: "Sexe" });
		const female = requireInstance(
			within(gender).getByRole("option", { name: "Femelle" }),
			HTMLOptionElement,
		);
		await fireEvent.change(gender, { target: { value: female.value } });
		await waitFor(async () => {
			const snapshot = await opened.model.snapshot();
			expect(snapshot.entries).toHaveLength(3);
			expect(
				inspectBuildings(snapshot.document).animals.find(
					(row) => row.id === COOP_ANIMALS.clucky,
				)?.raw,
			).toMatchObject({
				name: "Pivoine",
				Gender: "Female",
				type: "White Chicken",
			});
		});
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});

it("keeps a mobile adoption draft attached to the same building and species", async () => {
	const size = [window.innerWidth, window.innerHeight] as const;
	const opened = await openTestEditor(parser.parse(animalBuildingSaveXml()));
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(
			page.getByRole("link", { name: "Buildings & animals" }),
		);
		await page.findByRole("navigation", { name: "Buildings" });
		await browser.viewport(600, 900);
		const picker = requireInstance(
			await page.findByRole("combobox", { name: "Building" }),
			HTMLSelectElement,
		);
		await fireEvent.change(picker, { target: { value: BARN_ID } });
		await fireEvent.click(page.getByText("Adopt an animal", { exact: true }));
		const form = within(
			await page.findByRole("form", { name: "Adopt an animal" }),
		);
		const species = requireInstance(
			form.getByRole("combobox", { name: "Animal type" }),
			HTMLSelectElement,
		);
		await fireEvent.change(species, { target: { value: "Brown Cow" } });
		const draft = requireInstance(
			form.getByRole("textbox", { name: "New animal name" }),
			HTMLInputElement,
		);
		await fireEvent.input(draft, { target: { value: "Coop" } });

		// Even a typed name matching a vanilla building key stays verbatim.
		await activeLanguage.activate("fr");
		await page.findByRole("heading", { name: "Grange" });
		expect(page.getByRole("combobox", { name: "Bâtiment" })).toBe(picker);
		expect(picker.value).toBe(BARN_ID);
		expect(form.getByRole("combobox", { name: "Type d’animal" })).toBe(species);
		expect(species.value).toBe("Brown Cow");
		expect(form.getByRole("textbox", { name: "Nom du nouvel animal" })).toBe(
			draft,
		);
		expect(draft.value).toBe("Coop");
		await fireEvent.click(form.getByRole("button", { name: "Adopter" }));
		await page.findByRole("article", { name: "Animal : Coop" });
		await activeLanguage.activate("en");
		await page.findByRole("article", { name: "Coop animal" });
		const snapshot = await opened.model.snapshot();
		expect(snapshot.entries).toHaveLength(1);
		expect(
			inspectBuildings(snapshot.document).animals.find(
				(row) => row.raw?.name === "Coop",
			)?.raw?.type,
		).toBe("Brown Cow");
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
		await browser.viewport(...size);
	}
});
