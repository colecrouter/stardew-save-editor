import { render, within } from "@testing-library/svelte";
import { fromStore, writable } from "svelte/store";
import { expect, it } from "vitest";

import type { EditorLocale } from "$lib/i18n/languages.ts";

import AsyncResourceHarness from "./AsyncResourceHarness.svelte";

it("updates mounted names and descriptions from its own resource context", async () => {
	const language = writable<EditorLocale>("en");
	const view = render(AsyncResourceHarness, { language: fromStore(language) });
	const output = await view.findByText("Fixture wood description.");
	expect(output.dataset["shared"]).toBe("true");
	const other = render(AsyncResourceHarness, {
		language: { current: "en" },
	});
	await within(other.container).findByText("Fixture wood description.");

	// A switch and a return to the cached catalog preserve the same DOM node.
	language.set("fr");
	expect(
		await within(view.container).findByText("Cueillette de printemps"),
	).toBeTruthy();
	expect(
		await within(other.container).findByText("Spring Foraging"),
	).toBeTruthy();
	expect(await within(view.container).findByText("Palette: Bois")).toBeTruthy();
	expect(
		await within(other.container).findByText("Palette: Wood"),
	).toBeTruthy();
	const heading = await within(view.container).findByText(
		/Plage de Pélican - Supplies/,
	);
	expect(
		await within(other.container).findByText(/Pelican Beach - Supplies/),
	).toBeTruthy();
	expect(await within(view.container).findByText("Bois")).toBeTruthy();
	expect(
		await within(view.container).findByText("Plage de Pélican"),
	).toBeTruthy();
	expect(
		await within(other.container).findByText("Pelican Beach"),
	).toBeTruthy();
	expect(await view.findByText("Description du bois de test.")).toBe(output);
	expect(output.dataset["shared"]).toBe("true");
	expect(
		await within(other.container).findByText("Fixture wood description."),
	).not.toBe(output);
	language.set("en");
	expect(
		await within(view.container).findByText(/Pelican Beach - Supplies/),
	).toBe(heading);
	expect(await within(view.container).findByText("Pelican Beach")).toBeTruthy();
	expect(
		await within(view.container).findByText("Fixture wood description."),
	).toBe(output);
});
