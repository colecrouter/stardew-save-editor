import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";

import { inspectBuildings } from "../../src/lib/editor/farm/building-data";
import { buildingGuidanceResource } from "../../src/lib/editor/farm/building-guidance.ts";
import { farmAnimalsResource } from "../../src/lib/editor/farm/farm-animals.ts";
import { itemConstructionResource } from "../../src/lib/editor/inventory/item-construction.svelte.ts";
import { COOP_ANIMALS, COOP_ID } from "../helpers/animalBuildings";
import { requireInstance } from "../helpers/assertions.ts";
import { animalBuildingSaveXml } from "../integration/helpers/animal-building-save.ts";
import { openTestEditorFromBytes } from "../integration/helpers/import-save.ts";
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
	const opened = await openTestEditorFromBytes(
		new TextEncoder().encode(animalBuildingSaveXml()),
	);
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
	const opened = await openTestEditorFromBytes(
		new TextEncoder().encode(animalBuildingSaveXml()),
	);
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
