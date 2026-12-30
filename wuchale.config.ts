import { adapter } from "@wuchale/svelte";
import { defineConfig, pofile } from "wuchale";

import { languages } from "./src/lib/i18n/languages.ts";

const localesDir = "./src/lib/i18n/catalogs";

// Separate storage gives each feature its own translation even when
// another feature uses the same English text and context. Keep extraction
// restricted to presentation code so saved values remain untouched.
const sources = {
	appearance: [
		"src/lib/editor/appearance/AppearancePanel.svelte",
		"src/lib/editor/appearance/AppearancePreview.svelte",
		"src/lib/editor/appearance/FarmerPortrait.svelte",
		"src/lib/editor/appearance/i18n/*.svelte.ts",
	],
	calendar: [
		"src/lib/editor/calendar/*.svelte",
		"src/lib/editor/calendar/i18n/*.svelte.ts",
	],
	character: [
		"src/lib/editor/character/*.svelte",
		"src/lib/editor/character/i18n/*.svelte.ts",
	],
	community: [
		"src/lib/editor/community/!(BundlePanel).svelte",
		"src/lib/editor/community/i18n/*.svelte.ts",
	],
	events: [
		"src/lib/editor/events/*.svelte",
		"src/lib/editor/events/i18n/*.svelte.ts",
	],
	family: [
		"src/lib/editor/family/!(ChildPortrait).svelte",
		"src/lib/editor/family/i18n/*.svelte.ts",
	],
	farm: [
		"src/lib/editor/farm/*.svelte",
		"src/lib/editor/farm/i18n/*.svelte.ts",
	],
	farmers: [
		"src/lib/editor/farmers/*.svelte",
		"src/lib/editor/farmers/i18n/*.svelte.ts",
	],
	files: [
		"src/lib/editor/files/*.svelte",
		"src/lib/editor/files/i18n/*.svelte.ts",
	],
	inventory: [
		"src/lib/editor/inventory/!(BackpackItemVisual).svelte",
		"src/lib/editor/inventory/i18n/*.svelte.ts",
	],
	locations: [
		"src/lib/editor/locations/*.svelte",
		"src/lib/editor/locations/i18n/*.svelte.ts",
	],
	pets: [
		"src/lib/editor/pets/*.svelte",
		"src/lib/editor/pets/i18n/*.svelte.ts",
	],
	progress: [
		"src/lib/editor/progress/*.svelte",
		"src/lib/editor/progress/i18n/*.svelte.ts",
	],
	quests: [
		"src/lib/editor/quests/*.svelte",
		"src/lib/editor/quests/i18n/*.svelte.ts",
	],
	relationships: [
		"src/lib/editor/relationships/*.svelte",
		"src/lib/editor/relationships/i18n/*.svelte.ts",
	],
	review: [
		"src/lib/editor/review/ReconstructionPanel.svelte",
		"src/lib/editor/review/ReviewPanel.svelte",
	],
	shared: [
		"src/lib/editor/fields/FarmerSelector.svelte",
		"src/lib/editor/fields/StepperField.svelte",
		"src/lib/i18n/LanguagePicker.svelte",
		"src/lib/ui/art/BuildingSprite.svelte",
		"src/lib/ui/frame/EditorShell.svelte",
		"src/lib/ui/kit/StudyDialog.svelte",
		"src/routes/editor/+layout.svelte",
	],
	storage: [
		"src/lib/editor/storage/*.svelte",
		"src/lib/editor/storage/i18n/*.svelte.ts",
	],
	workspace: ["src/lib/editor/workspace/*.svelte"],
};

// Wuchale resolves a loader by adapter name. Each entry point re-exports
// the same reactive runtime so a switch updates every feature together.
export default defineConfig({
	locales: [...languages],
	localesDir,
	adapters: Object.fromEntries(
		Object.entries(sources).map(([feature, files]) => [
			feature,
			adapter({
				files,
				storage: pofile({ location: `${localesDir}/${feature}/{locale}.po` }),
				loading: { direct: true },
				loader: "custom",
			}),
		]),
	),
});
