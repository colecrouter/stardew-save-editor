import type { ViteUserConfig } from "vite-plus";

// Reuse the same commands in the aggregate check and standalone tasks. The
// aggregate runs them directly to avoid reloading Kit's config after sync.
const lintCommands = {
	// Vite+ also ships an unpatched tsrs. Select Effect's type-aware linter
	// explicitly so the configured Effect rules are available on every install.
	"lint:oxlint": "effect-tsgo vp lint",
	"lint:svelte":
		"rsvelte lint -c config/rsvelte/lint.json --deny-warnings --ignore-pattern '**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,vue}' src tests",
};
const syncFixtureTypes = "node tools/sync-fixtures.mts";
const checkGameData =
	"effect-tsgo tsrs --noEmit -p tools/game-data/tsconfig.json";
// The app and test projects launch the Svelte content mapper. Grant external
// code execution only to those checks so Node tooling stays script-only.
const checkAppTypes =
	"effect-tsgo tsrs --runExternalCode --noEmit -p tsconfig.app.json";
const checkToolingTypes = [
	"effect-tsgo tsrs --noEmit -p config/tsconfig.node.json",
	"effect-tsgo tsrs --noEmit -p config/tsconfig.tools.json",
];

export const run = {
	tasks: {
		"build:game-resources": {
			command: "vp build",
			dependsOn: ["dump:checkout"],
			// A production build can upload Sentry source maps.
			cache: false,
		},
		dump: {
			command: "dotnet run --project tools/xnbhack/AssetDump.csproj",
			// The exporter reads a local game installation and writes to a user-selected path.
			cache: false,
		},
		"assets:restore": {
			command: "node tools/restore-game-assets.mts",
			// Restore requires the decryption identity and an absent destination on every run.
			cache: false,
		},
		"assets:publish": {
			command: "node tools/publish-game-assets.mts",
			cache: false,
		},
		"dump:checkout": {
			command: "dotnet run --project tools/xnbhack/AssetDump.csproj --checkout",
			// Refresh the checkout from the local game installation.
			cache: false,
		},
		"test:asset-dump":
			"dotnet run --project tools/xnbhack/tests/WorkspaceTests.csproj",
		// Lint can load the production config and rewrite Kit's asset types.
		// Run it before the type-check tasks restore the fixture types.
		// Standalone TypeScript projects use the Effect-patched tsrs build.
		check: [
			...Object.values(lintCommands),
			syncFixtureTypes,
			checkGameData,
			...checkToolingTypes,
			checkAppTypes,
			"effect-tsgo tsrs --runExternalCode --noEmit -p tsconfig.tests.json",
		],
		"test:browser": "vp test run --project browser --project browser-routes",
		"test:editor": {
			command: "vp test run tests/editor",
			dependsOn: ["sync"],
		},
		"emulate:webkit": {
			command: "node tests/webkit.js",
			// Launch an interactive browser against the current dev server.
			cache: false,
		},
		"check:types": {
			command: checkAppTypes,
			dependsOn: ["sync"],
		},
		"effect:diagnostics": "effect-tsgo diagnostics --project tsconfig.app.json",
		sync: syncFixtureTypes,
		"check:asset-dump":
			"dotnet build tools/xnbhack/tests/WorkspaceTests.csproj",
		"game-data:generate": "dotnet run --project tools/game-data -- generate",
		"test:game-data": {
			command:
				"node --test tools/game-data/tests/runtime.node.ts tools/game-data/tests/values.node.ts tools/game-data/tests/codecs.node.ts",
			dependsOn: ["check:game-data"],
		},
		"check:game-data": checkGameData,
		"test:browser:save-processing": {
			command: "node tools/verify-save-processing-browser.mts",
			// The target URL can serve a different build between invocations.
			cache: false,
		},
		lint: Object.values(lintCommands),
		"check:tooling": {
			command: checkToolingTypes,
			dependsOn: ["check:game-data", "sync"],
		},
		"effect:diagnostics:tests":
			"effect-tsgo diagnostics --project tsconfig.tests.json",
		"benchmark:toolchain": {
			command: "node scripts/benchmark-toolchain.mjs",
			// Each invocation measures fresh compiler and test processes.
			cache: false,
		},
		"game-data:fixtures": "node tools/game-data/tests/regenerate-fixtures.mjs",
		"check:game-data:fixtures":
			"node tools/game-data/tests/regenerate-fixtures.mjs --check",
		"test:game-data:compiler": [
			"dotnet build tools/game-data --nologo --verbosity quiet",
			"node --test tools/game-data/tests/compiler.node.ts",
		],
		...lintCommands,
	},
} satisfies NonNullable<ViteUserConfig["run"]>;
