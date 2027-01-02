import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { expect, it } from "vitest";

import { readFarmSettings } from "../../src/lib/editor/farm/farm-operations.ts";
import { layoutName } from "../../src/lib/editor/farm/i18n/creation.svelte.ts";
import { activeLanguage } from "../../src/lib/i18n/language.svelte.ts";
import { documentFixture } from "../helpers/fixtures/document.ts";
import { calendarFarmFixture } from "../helpers/fixtures/farm.ts";
import { openTestEditor } from "../helpers/open-editor.ts";
import WorkspaceHarness from "./WorkspaceHarness.svelte";

// Known-field decoding rejects malformed layout values on import. The defensive
// read model must still distinguish opaque values from named modded maps without
// rewriting either representation when used against an existing document.
it.each([
	{ value: "0", label: "Standard" },
	{ value: "1", label: "Riverland" },
	{ value: "2", label: "Forest" },
	{ value: "3", label: "Hill-top" },
	{ value: "4", label: "Wilderness" },
	{ value: "5", label: "Four Corners" },
	{ value: "6", label: "Beach" },
	{ value: "ModdedMap", label: "Custom (ModdedMap)" },
	{ value: "MeadowlandsFarm", label: "Meadowlands" },
	{ value: undefined, label: "Custom (not recorded)" },
	{ value: null, label: "Custom (not recorded)" },
	{ value: { map: "ModdedMap" }, label: "Custom (unsupported saved value)" },
	{ value: ["ModdedMap"], label: "Custom (unsupported saved value)" },
	{ value: false, label: "Custom (unsupported saved value)" },
	// The editor's decoded contract requires strings, even for numeric-looking IDs.
	// A legacy numeric representation is malformed here and is not silently normalized.
	{ value: 3, label: "Custom (unsupported saved value)" },
])(
	"projects layout $value as $label without mutating it",
	({ value, label }) => {
		const document = documentFixture();
		Object.assign(document.SaveGame, { whichFarm: value });
		const baseline = structuredClone(document);
		expect(layoutName(readFarmSettings(document).creation.layout)).toBe(label);
		expect(document).toEqual(baseline);
	},
);

it("translates rejected edits, custom modes and farm history without translating the saved name", async () => {
	const document = calendarFarmFixture();
	// Simulate a modded value outside the vanilla reward enum.
	Object.assign(document.SaveGame, { shuffleMineChests: "Mod.Rewards" });
	const opened = await openTestEditor(document);
	const page = render(WorkspaceHarness, { model: opened.model });
	try {
		await fireEvent.click(page.getByRole("link", { name: "Farm settings" }));
		const name = await page.findByRole("textbox", { name: "Farm name" });
		// Translate the rejection while the same field still owns the draft.
		name.focus();
		await fireEvent.input(name, { target: { value: "   " } });
		await page.findByText("Enter a farm name.");
		await activeLanguage.activate("fr");
		await page.findByText("Saisissez un nom de ferme.");
		expect(page.getByRole("textbox", { name: "Nom de la ferme" })).toBe(name);
		expect(name.getAttribute("aria-invalid")).toBe("true");
		expect(
			page.getByRole("option", { name: "Personnalisées (Mod.Rewards)" }),
		).toHaveProperty("value", "Mod.Rewards");
		// A name identical to a reward ID must remain literal player text.
		await fireEvent.input(name, { target: { value: "Remixed" } });
		await fireEvent.blur(name);
		await waitFor(() =>
			expect(page.queryByText("Saisissez un nom de ferme.")).toBeNull(),
		);
		await activeLanguage.activate("en");
		await fireEvent.click(
			await page.findByRole("link", { name: "Review changes" }),
		);
		await fireEvent.click(
			await page.findByText("Edit history", { selector: "summary" }),
		);
		const entry = await page.findByText("Rename farm to Remixed", {
			selector: "strong",
		});
		await activeLanguage.activate("fr");
		await waitFor(() =>
			expect(entry.textContent).toMatch(/Renommer la ferme en .*Remixed/),
		);
		const group = within(
			await page.findByRole("region", { name: "Paramètres de la ferme" }),
		);
		expect(
			group.getByRole("row", { name: /Nom de la ferme.*Remixed/ }),
		).toBeTruthy();
		await fireEvent.click(page.getByRole("button", { name: "Annuler" }));
		await page.findByText(/Modification annulée.*Renommer la ferme.*Remixed/);
		await fireEvent.click(page.getByRole("button", { name: "Rétablir" }));
		await page.findByText(/Modification rétablie.*Renommer la ferme.*Remixed/);
	} finally {
		page.unmount();
		await activeLanguage.activate("en");
		await opened.close();
	}
});
