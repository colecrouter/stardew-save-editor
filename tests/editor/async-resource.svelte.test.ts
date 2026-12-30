import { render } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { itemDescriptionsResource } from "../../src/lib/editor/inventory/item-descriptions.ts";
import AsyncResourceHarness from "./AsyncResourceHarness.svelte";

it("updates a native async derived lookup when the catalog changes in place", async () => {
	const english = itemDescriptionsResource.forLanguage("en");
	const view = render(AsyncResourceHarness, { request: english });
	const output = await view.findByText("Fixture wood description.");

	// A fresh request and a previously resolved one must update the same
	// mounted element, without rebuilding the view to capture the new value.
	await view.rerender({ request: itemDescriptionsResource.forLanguage("fr") });
	expect(await view.findByText("Description du bois de test.")).toBe(output);

	await view.rerender({ request: english });
	expect(await view.findByText("Fixture wood description.")).toBe(output);
});
