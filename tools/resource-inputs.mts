// Full catalogs include English. Translation overlays reuse the existing
// source fields in the game definitions and saves for English.
export const localizedInputs = new Map<
	string,
	{ owner: string; overlay?: boolean }
>([
	["item-names", { owner: "src/lib/editor/inventory/item-names.svelte.ts" }],
	[
		"item-descriptions",
		{ owner: "src/lib/editor/inventory/item-descriptions.svelte.ts" },
	],
	[
		"location-names",
		{ owner: "src/lib/editor/locations/location-names.svelte.ts" },
	],
	[
		"achievement-text",
		{
			owner: "src/lib/editor/progress/achievement-text.svelte.ts",
			overlay: true,
		},
	],
	[
		"bundle-names",
		{ owner: "src/lib/editor/community/bundle-names.svelte.ts", overlay: true },
	],
	[
		"quest-text",
		{ owner: "src/lib/editor/quests/game-text.svelte.ts", overlay: true },
	],
	[
		"qi-text",
		{ owner: "src/lib/editor/quests/game-text.svelte.ts", overlay: true },
	],
	[
		"building-text",
		{ owner: "src/lib/editor/farm/building-text.svelte.ts", overlay: true },
	],
]);

// Each migrated JSON input has one runtime owner. Names match the resource
// alias, production export and synthetic fixture. Use true for a matching
// JSON filename or specify a fixture module when layouts share sample data.
type ResourceInput = readonly [
	string,
	{
		readonly owner: string;
		readonly fixture: true | string;
	},
];

const inputs: ResourceInput[] = [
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
