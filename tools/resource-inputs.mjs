// Each migrated JSON input has one runtime owner. Names match the resource
// alias, production export and optional synthetic fixture.
/** @type {[string, { readonly owner: string, readonly fixture?: true | string }][]} */
const inputs = [
	[
		"building-sprites",
		{ owner: "src/lib/ui/art/building-sprites.svelte.ts", fixture: true },
	],
	[
		"farmanimals",
		{ owner: "src/lib/editor/farm/farm-animals.svelte.ts", fixture: true },
	],
	[
		"pets",
		{ owner: "src/lib/editor/pets/pet-appearance.svelte.ts", fixture: true },
	],
	[
		"farmer-appearance",
		{
			owner: "src/lib/editor/appearance/farmer-appearance.svelte.ts",
			fixture: true,
		},
	],
	[
		"farm-seeds",
		{ owner: "src/lib/editor/locations/farm-seeds.svelte.ts", fixture: true },
	],
	[
		"progress",
		{
			owner: "src/lib/editor/progress/progress-diagnostics.svelte.ts",
			fixture: true,
		},
	],
	[
		"achievement-requirements",
		{
			owner: "src/lib/editor/progress/progress-diagnostics.svelte.ts",
			fixture: true,
		},
	],
	[
		"building-guidance",
		{ owner: "src/lib/editor/farm/building-guidance.svelte.ts", fixture: true },
	],
	[
		"farm-map-rules",
		{
			owner: "src/lib/editor/locations/farm-map-rules.svelte.ts",
			fixture: true,
		},
	],
	[
		"gifttastes",
		{
			owner: "src/lib/editor/relationships/gift-tastes.svelte.ts",
			fixture: true,
		},
	],
	[
		"item-construction",
		{ owner: "src/lib/editor/inventory/item-construction.svelte.ts" },
	],
	[
		"item-descriptions",
		{
			owner: "src/lib/editor/inventory/item-descriptions.svelte.ts",
			fixture: true,
		},
	],
	["iteminfo", { owner: "src/lib/editor/inventory/item-metadata.svelte.ts" }],
	[
		"qiquests",
		{
			owner: "src/lib/editor/quests/qi-order-templates.svelte.ts",
			fixture: true,
		},
	],
	[
		"quests",
		{ owner: "src/lib/editor/quests/story-quests.svelte.ts", fixture: true },
	],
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

export const resourceInputs = new Map(inputs);
