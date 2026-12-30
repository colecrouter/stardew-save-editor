// Each migrated JSON input has one runtime owner. Names match the resource
// alias, production export and synthetic fixture. Use true for a matching
// JSON filename or specify a fixture module when layouts share sample data.
type ResourceInput = readonly [
	string,
	{
		readonly owner: string;
		readonly fixture: true | string;
		readonly optional?: boolean;
	},
];

const inputs: ResourceInput[] = [
	// The older game bundle only has English progress and saved bundle text.
	// A missing French table must leave those fallbacks usable.
	[
		"achievement-text-fr",
		{
			owner: "src/lib/editor/progress/achievement-text.ts",
			fixture: true,
			optional: true,
		},
	],
	[
		"bundle-names-fr",
		{
			owner: "src/lib/editor/community/i18n/labels.svelte.ts",
			fixture: true,
			optional: true,
		},
	],
	// Older pinned bundles predate localized item text. Allow the UI to
	// fall back to the lookup name and the original English descriptions.
	[
		"item-names-en",
		{
			owner: "src/lib/editor/inventory/item-names.ts",
			fixture: true,
			optional: true,
		},
	],
	[
		"item-names-fr",
		{
			owner: "src/lib/editor/inventory/item-names.ts",
			fixture: true,
			optional: true,
		},
	],
	[
		"item-descriptions-fr",
		{
			owner: "src/lib/editor/inventory/item-descriptions.ts",
			fixture: true,
			optional: true,
		},
	],
	[
		"buildings",
		{ owner: "src/lib/editor/farm/animalBuildingData.ts", fixture: true },
	],
	[
		"character-names",
		{
			owner: "src/lib/editor/family/reserved-character-names.ts",
			fixture: true,
		},
	],
	["dimensions", { owner: "src/lib/ui/art/Sprite.svelte.ts", fixture: true }],
	[
		"floor-swatches",
		{ owner: "src/lib/editor/locations/flooring.ts", fixture: true },
	],
	// Older exports omit these labels. Unknown locations keep their saved IDs.
	[
		"location-names-en",
		{
			owner: "src/lib/editor/locations/location-names.ts",
			fixture: true,
			optional: true,
		},
	],
	[
		"location-names-fr",
		{
			owner: "src/lib/editor/locations/location-names.ts",
			fixture: true,
			optional: true,
		},
	],
	[
		"location-weather",
		{ owner: "src/lib/editor/calendar/locationWeather.ts", fixture: true },
	],
	[
		"progress-collections",
		{ owner: "src/lib/editor/progress/collection-catalog.ts", fixture: true },
	],
	[
		"cookingrecipeoutputs",
		{ owner: "src/lib/editor/progress/recipe-data.ts", fixture: true },
	],
	[
		"cookingrecipes",
		{ owner: "src/lib/editor/progress/recipe-data.ts", fixture: true },
	],
	[
		"craftingrecipeoutputs",
		{ owner: "src/lib/editor/progress/recipe-data.ts", fixture: true },
	],
	[
		"craftingrecipes",
		{ owner: "src/lib/editor/progress/recipe-data.ts", fixture: true },
	],
	[
		"building-sprites",
		{ owner: "src/lib/ui/art/building-sprites.ts", fixture: true },
	],
	[
		"farmanimals",
		{ owner: "src/lib/editor/farm/farm-animals.ts", fixture: true },
	],
	["pets", { owner: "src/lib/editor/pets/pet-appearance.ts", fixture: true }],
	[
		"farmer-appearance",
		{
			owner: "src/lib/editor/appearance/farmer-appearance.ts",
			fixture: true,
		},
	],
	[
		"farm-seeds",
		{ owner: "src/lib/editor/locations/farm-seeds.ts", fixture: true },
	],
	[
		"progress",
		{
			owner: "src/lib/editor/progress/progress-diagnostics.ts",
			fixture: true,
		},
	],
	[
		"achievement-requirements",
		{
			owner: "src/lib/editor/progress/progress-diagnostics.ts",
			fixture: true,
		},
	],
	[
		"building-guidance",
		{ owner: "src/lib/editor/farm/building-guidance.ts", fixture: true },
	],
	[
		"farm-map-rules",
		{
			owner: "src/lib/editor/locations/farm-map-rules.ts",
			fixture: true,
		},
	],
	[
		"gifttastes",
		{
			owner: "src/lib/editor/relationships/gift-tastes.ts",
			fixture: true,
		},
	],
	[
		"item-construction",
		{
			owner: "src/lib/editor/inventory/item-construction.svelte.ts",
			fixture: true,
		},
	],
	[
		"item-descriptions",
		{
			owner: "src/lib/editor/inventory/item-descriptions.ts",
			fixture: true,
		},
	],
	[
		"iteminfo",
		{
			owner: "src/lib/editor/inventory/item-metadata.ts",
			fixture: true,
		},
	],
	[
		"qiquests",
		{
			owner: "src/lib/editor/quests/qi-order-templates.ts",
			fixture: true,
		},
	],
	// Older resources retain the original English quest definitions.
	[
		"quest-text-fr",
		{
			owner: "src/lib/editor/quests/game-text.ts",
			fixture: true,
			optional: true,
		},
	],
	[
		"qi-text-fr",
		{
			owner: "src/lib/editor/quests/game-text.ts",
			fixture: true,
			optional: true,
		},
	],
	[
		"building-text-fr",
		{
			owner: "src/lib/editor/farm/i18n/game-text.svelte.ts",
			fixture: true,
			optional: true,
		},
	],
	["quests", { owner: "src/lib/editor/quests/story-quests.ts", fixture: true }],
];

// Synthetic scenery shares four fixture modules matching the mask dimensions.
const farmArtFixtures = {
	Farm: "standard",
	Farm_Combat: "standard",
	Farm_Combat_GreenhouseMoved: "standard",
	Farm_Fishing: "standard",
	Farm_Foraging: "standard",
	Farm_FourCorners: "corners",
	Farm_FourCorners_GreenhouseMoved: "corners",
	Farm_GreenhouseMoved: "standard",
	Farm_Island: "island",
	Farm_Mining: "standard",
	Farm_Mining_GreenhouseMoved: "standard",
	Farm_Ranching: "ranching",
};
for (const [layout, fixture] of Object.entries(farmArtFixtures))
	inputs.push([
		`farm-map-art-${layout}`,
		{
			owner: "src/lib/editor/locations/farm-map-art.ts",
			fixture: `farm-map-art-${fixture}.ts`,
		},
	]);

export const resourceInputs = new Map<string, ResourceInput[1]>(inputs);
