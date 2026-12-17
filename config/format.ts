import type { ViteUserConfig } from "vite-plus";

export const fmt = {
	// Svelte formatting is opt-in in Oxfmt; preserve the existing component policy.
	svelte: true,
	useTabs: true,
	endOfLine: "lf",
	printWidth: 80,
	// Preserve documented import sections while sorting declarations within them.
	sortImports: {
		internalPattern: [
			"$lib/",
			"$types/",
			"$generated/",
			"$resources/",
			"$app/",
		],
		groups: [
			"builtin",
			"external",
			"internal",
			["parent", "sibling", "index"],
			"style",
			"unknown",
		],
		partitionByComment: true,
		sortSideEffects: false,
	},
	sortPackageJson: false,
	ignorePatterns: [
		"content/**",
		"generated/**",
		"static/**",
		"**/package-lock.json",
		".cache/**",
		"tools/xnbhack/upstream/**",
		"tools/game-data/tests/generated/**",
	],
	overrides: [
		{
			files: [
				"src/lib/editor/**/*.svelte",
				"src/lib/ui/kit/**/*.svelte",
				"tests/ui/**/*.svelte",
			],
			options: {
				htmlWhitespaceSensitivity: "ignore",
				singleAttributePerLine: true,
				bracketSameLine: false,
			},
		},
	],
} satisfies NonNullable<ViteUserConfig["fmt"]>;
