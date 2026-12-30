import { adapter } from "@wuchale/svelte";
import { defineConfig } from "wuchale";

import { languages } from "./src/lib/i18n/languages.ts";

export default defineConfig({
	locales: [...languages],
	localesDir: "./src/lib/i18n/catalogs",
	adapters: {
		// Pilot only presentation components. Save values and domain messages
		// stay outside extraction until their display boundaries are identified.
		main: adapter({
			files: [
				"src/lib/i18n/LanguagePicker.svelte",
				"src/lib/editor/files/*.svelte",
				"src/lib/editor/workspace/*.svelte",
				"src/lib/ui/frame/EditorShell.svelte",
				"src/lib/ui/kit/StudyDialog.svelte",
				"src/routes/editor/+layout.svelte",
				"src/lib/editor/calendar/*.svelte",
				"src/lib/editor/community/!(BundlePanel).svelte",
				"src/lib/editor/progress/*.svelte",
				"src/lib/editor/quests/*.svelte",
				"src/lib/editor/family/!(ChildPortrait).svelte",
				"src/lib/editor/relationships/*.svelte",
				"src/lib/editor/character/*.svelte",
				"src/lib/editor/appearance/AppearancePanel.svelte",
				"src/lib/editor/fields/StepperField.svelte",
				"src/lib/editor/farm/*.svelte",
				"src/lib/editor/locations/*.svelte",
				"src/lib/ui/art/BuildingSprite.svelte",
				"src/lib/editor/review/ReconstructionPanel.svelte",
				"src/lib/editor/appearance/FarmerPortrait.svelte",
				"src/lib/editor/appearance/AppearancePreview.svelte",
				"src/lib/editor/fields/FarmerSelector.svelte",
				"src/lib/editor/events/*.svelte",
				"src/lib/editor/farmers/*.svelte",
				"src/lib/editor/pets/*.svelte",
				"src/lib/editor/storage/*.svelte",

				"src/lib/editor/review/ReviewPanel.svelte",
				"src/lib/editor/inventory/!(BackpackItemVisual).svelte",
				"src/lib/editor/*/i18n/*.svelte.ts",
			],
			// The pilot catalogs are small. Bundle them so English exists before
			// the picker mounts and switching has no download to race.
			loading: { direct: true },
			loader: "custom",
		}),
	},
});
