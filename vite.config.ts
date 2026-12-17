import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { sentrySvelteKit } from "@sentry/sveltekit/vite";
import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { playwright } from "@vitest/browser-playwright";
import legacy from "vite-plugin-sveltekit-legacy";
import { defineConfig, type ViteUserConfig } from "vite-plus";
import { configDefaults, type UserWorkspaceConfig } from "vitest/config";

import { lintPolicy } from "./lint-policy.ts";
import { checkEditorRouting } from "./tests/helpers/editor-routing-command.ts";
import { testTimeouts } from "./tests/helpers/timeouts.ts";
import { loadLocalGameAssets } from "./tools/local-game-assets.mts";
import { resourceInputs } from "./tools/resource-inputs.mts";
import { releaseStagedAssets } from "./tools/staged-assets.mts";

const runningTests = (process.env["VITEST"] ?? "").length > 0;
const routedNavigationTest = "tests/editor/routed-navigation.svelte.test.ts";

// Keep component rendering and real routing on the same browser harness.
const browserProject = (tests: NonNullable<UserWorkspaceConfig["test"]>) =>
	({
		extends: true,
		resolve: { conditions: ["browser"] },
		test: {
			...tests,
			setupFiles: [
				"./tests/helpers/fixture-browser-setup.ts",
				"@testing-library/svelte/vitest",
				"./tests/helpers/setup-dom.ts",
				"./tests/helpers/setup.ts",
			],
			browser: {
				enabled: true,
				headless: true,
				// Match the desktop navigation used by workspace tests. Responsive
				// tests resize explicitly when exercising the phone section picker.
				viewport: { width: 1280, height: 900 },
				provider: playwright({ actionTimeout: testTimeouts.assertion }),
				instances: [{ browser: "chromium" }],
				commands: { checkEditorRouting },
			},
		},
	}) satisfies UserWorkspaceConfig & { extends: true };

const editorConfig = (
	mode: string,
	useFixtures: boolean,
	game?: ReturnType<typeof loadLocalGameAssets>,
	stagedAssets = game?.assets,
): ViteUserConfig => ({
	// Parallel browser runs must not replace each other's optimized dependency
	// URLs. Keep test caches with their process-owned Kit output; app caching stays
	// conventional for development and builds.
	cacheDir: runningTests
		? `.svelte-kit/vitest/${process.pid}/cache`
		: "node_modules/.vite",
	// Share formatting and linting with the same versioned toolchain as builds/tests.
	fmt: {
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
	},
	lint: lintPolicy,
	run: {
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
				command:
					"dotnet run --project tools/xnbhack/AssetDump.csproj --checkout",
				// Refresh the checkout from the local game installation.
				cache: false,
			},
			"test:asset-dump":
				"dotnet run --project tools/xnbhack/tests/WorkspaceTests.csproj",
			// Lint can load the production config and rewrite Kit's asset types.
			// Run it before the type-check tasks restore the fixture types.
			check: [
				"vpr lint",
				"vpr check:tooling",
				"vpr check:types",
				"node node_modules/@typescript/native/bin/tsc --noEmit -p tsconfig.tests.json",
				"svelte-check --fail-on-warnings --tsgo --tsconfig ./tsconfig.tests.json",
				"svelte-check --fail-on-warnings --tsgo --tsconfig ./tsconfig.app.json",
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
				command:
					"node node_modules/@typescript/native/bin/tsc --noEmit -p tsconfig.app.json",
				dependsOn: ["sync"],
			},
			"effect:diagnostics":
				"effect-tsgo diagnostics --project tsconfig.app.json",
			sync: "node tools/sync-fixtures.mts",
			"check:asset-dump":
				"dotnet build tools/xnbhack/tests/WorkspaceTests.csproj",
			"game-data:generate": "dotnet run --project tools/game-data -- generate",
			"test:game-data": {
				command:
					"node --test tools/game-data/tests/runtime.node.ts tools/game-data/tests/values.node.ts tools/game-data/tests/codecs.node.ts",
				dependsOn: ["check:game-data"],
			},
			"check:game-data":
				"node node_modules/@typescript/native/bin/tsc --noEmit -p tools/game-data/tsconfig.json",
			"test:browser:save-processing": {
				command: "node tools/verify-save-processing-browser.mts",
				// The target URL can serve a different build between invocations.
				cache: false,
			},
			lint: ["vpr lint:oxlint", "vpr lint:svelte"],
			"check:tooling": {
				command: [
					"node node_modules/@typescript/native/bin/tsc --noEmit -p tsconfig.node.json",
					"node node_modules/@typescript/native/bin/tsc --noEmit -p tsconfig.tools.json",
				],
				dependsOn: ["check:game-data", "sync"],
			},
			"effect:diagnostics:tests":
				"effect-tsgo diagnostics --project tsconfig.tests.json",
			"benchmark:toolchain": {
				command: "node scripts/benchmark-toolchain.mjs",
				// Each invocation measures fresh compiler and test processes.
				cache: false,
			},
			"game-data:fixtures":
				"node tools/game-data/tests/regenerate-fixtures.mjs",
			"check:game-data:fixtures":
				"node tools/game-data/tests/regenerate-fixtures.mjs --check",
			"test:game-data:compiler": [
				"dotnet build tools/game-data --nologo --verbosity quiet",
				"node --test tools/game-data/tests/compiler.node.ts",
			],
			"lint:oxlint": "vp lint",
			"lint:svelte": "eslint . --max-warnings 0",
		},
	},
	// Forecast icons are bundled imports, so they need a stand-in at import
	// time. The fixture public tree handles the images served by URL.
	...(useFixtures
		? {
				resolve: {
					alias: [
						{
							find: /^\.\/weather\/[^/]+\.png$/,
							replacement: fileURLToPath(
								new URL("./tests/fixtures/weather.png", import.meta.url),
							),
						},
					],
				},
			}
		: {}),

	plugins: [
		stagedAssets === undefined
			? undefined
			: {
					name: "release-staged-dev-assets",
					apply: "serve",
					// A dev restart creates a new tree before closing the old
					// server. The old config owns its own copy and can release it.
					closeBundle() {
						releaseStagedAssets(stagedAssets);
					},
				},
		mode === "production" || mode === "fixtures" || mode === "game-release"
			? sentrySvelteKit({
					// The fixture build still needs the plugin's Kit 3 client
					// transform. A build without credentials still needs that transform.
					...(mode === "fixtures" || process.env["SENTRY_AUTH_TOKEN"] === ""
						? { authToken: "", telemetry: false, sourcemaps: { disable: true } }
						: process.env["SENTRY_AUTH_TOKEN"] === undefined
							? {}
							: { authToken: process.env["SENTRY_AUTH_TOKEN"] }),
					org: "cole-crouter",
					project: "stardew-save-editor",
					bundleSizeOptimizations: {
						excludeReplayIframe: true,
						excludeReplayShadowDom: true,
						excludeDebugStatements: true,
					},
				})
			: undefined,
		sveltekit({
			// Kit briefly writes an empty asset manifest while resolving config.
			// Give each test process its own generated modules so concurrent tests,
			// checks or dev servers cannot make a browser cache that empty manifest.
			// Kit resolves its runtime aliases from this directory; normal tooling
			// keeps the conventional output and generated type locations.
			outDir: runningTests
				? `.svelte-kit/vitest/${process.pid}`
				: ".svelte-kit",
			// Fixtures and real exports each supply Kit a complete asset manifest.
			...(stagedAssets !== undefined && { files: { assets: stagedAssets } }),
			// Preserve the static GitHub Pages deployment while Kit owns its Vite configuration.
			adapter: adapter(),
			alias: {
				// Kit 3 no longer supplies $lib; keep existing imports stable in this tooling migration.
				$lib: "./src/lib",
				$types: "./src/types",
				$generated: "./generated",
				// Lint uses the same names to enforce the resource owners.
				...Object.fromEntries(
					[...resourceInputs].map(([name, input]) => [
						`$resources/${name}`,
						useFixtures
							? `./tests/fixtures/${input.fixture === true ? `${name}.json` : input.fixture}`
							: game
								? join(game.generated, `${name}.json`)
								: `./generated/${name}.json`,
					]),
				),
			},
			paths: {
				base:
					process.env["NODE_ENV"] === "production"
						? "/stardew-save-editor"
						: "",
			},
			prerender: {
				handleHttpError: "warn",
			},
			csp: {
				mode: "auto",
				directives: {
					"connect-src": ["self", "*.sentry.io", "*.ingest.us.sentry.io"],
					"script-src": ["self", "unsafe-inline"],
					"worker-src": ["self", "blob:"],
					// Images (CSS ones included) only come from the site itself, so text from an
					// uploaded save can never make the page fetch an image from another host
					"img-src": ["self", "data:", "blob:"],
				},
			},
			// Rendering tests use the normal CSS pipeline, including asset URLs.
			// The inspector injects an application mount, which is unrelated to test
			// rendering and must not enter isolated Browser Mode module graphs.
			inspector: !runningTests,
		}),
		legacy({
			// Native structuredClone is part of the supported browser baseline.
			modernTargets: [
				"chrome >= 100",
				"edge >= 100",
				"firefox >= 100",
				"safari >= 15.4",
				"ios >= 15.4",
			],
		}),
	],
	server: {
		fs: {
			// Allow external catalog imports from the selected export only. The
			// public art is already staged inside the project for Kit's manifest.
			allow: game ? [".", game.generated] : ["."],
		},
	},
	optimizeDeps: {
		// Scan browser workers before opening a save starts them. Preserve Kit's
		// route scan and server exclusions so server-only imports stay out.
		entries: [
			"src/routes/**/+*.{svelte,js,ts}",
			"!src/routes/**/+*server.*",
			"src/**/*.worker.ts",
		],
		// Prebundle known browser dependencies together on cold starts, including
		// the worker-only runner, rather than discovering them during page use.
		// Keep discovery enabled for new imports; list only used Effect subpaths
		// to avoid eagerly optimizing its entire export surface.
		include: [
			"idb",
			"@sentry/sveltekit",
			"@effect/platform-browser/BrowserWorker",
			"@effect/platform-browser/BrowserWorkerRunner",
			"bits-ui",
			"effect-atom-svelte",
			"effect",
			"effect/Schema",
			"effect/SchemaTransformation",
			"effect/encoding",
			"effect/reactivity/Atom",
			"effect/reactivity/AtomRegistry",
			"effect/rpc/Rpc",
			"effect/rpc/RpcClient",
			"effect/rpc/RpcGroup",
			"effect/rpc/RpcServer",
			"effect/workers/Transferable",
			"effect/workers/Worker",
			"mutative",
			"pako",
		],
	},
	test: {
		// All projects share stuck-test guards; assertions have their own retry
		// budget so a missing UI state fails before the enclosing test expires.
		testTimeout: testTimeouts.test,
		hookTimeout: testTimeouts.hook,
		// Assertions must execute, including those inside Effect generators and helpers.
		expect: {
			requireAssertions: true,
			poll: { timeout: testTimeouts.assertion },
		},
		css: true,
		// Domain tests use native Node globals; rendering tests opt into the DOM.
		projects: [
			{
				extends: true,
				test: {
					name: "node",
					environment: "node",
					// Keep rendering tests in the Svelte project and preserve runner exclusions.
					exclude: [...configDefaults.exclude, "**/*.svelte.test.ts"],
					setupFiles: ["./tests/helpers/fixture-setup.ts"],
				},
			},
			browserProject({
				name: "browser",
				include: ["**/*.svelte.test.ts"],
				exclude: [...configDefaults.exclude, routedNavigationTest],
			}),
			// Real routing boots a second Kit server on a cold cache. Run it
			// after the parallel suites finish compiling their own modules.
			browserProject({
				name: "browser-routes",
				include: [routedNavigationTest],
				sequence: { groupOrder: 1 },
			}),
		],
		// Preparation stays in Node; each runtime loads a private decoded baseline
		// through its own filesystem adapter while preserving bigint values.
		globalSetup: ["./tests/helpers/global-setup.ts"],
		// Required for SvelteKit with Vite 7+
		// Ensures that SvelteKit's virtual modules ($app, __sveltekit) are properly resolved
		server: {
			deps: {
				inline: [
					/@sveltejs\/kit/,
					/@sentry\/sveltekit/,
					// Load the Effect adapter through the test runner so its test
					// declarations use the same Vitest suite state as direct imports.
					/@effect\/vitest/,
				],
			},
		},
	},
});

export default defineConfig(async ({ command, mode, isPreview }) => {
	const useFixtures = runningTests || mode === "fixtures";
	// Pages selects the restored export explicitly after verifying the pin.
	if (command === "build" && mode === "game-release" && !useFixtures) {
		return editorConfig(
			mode,
			false,
			loadLocalGameAssets(process.env["STARDEW_RESOURCE_PATH"]),
		);
	}
	// The dev server reads the same directory that the exporter writes.
	// Fixture and test runs supply their own catalogs and asset manifest.
	const localGame = command === "serve" && isPreview !== true && !useFixtures;
	if (!localGame) {
		// Only fixture runs load the synthetic catalogs and image generator.
		if (!useFixtures) return editorConfig(mode, false);
		const { makeFixtureAssets } =
			await import("./tests/helpers/fixture-assets.ts");
		return editorConfig(
			mode,
			true,
			undefined,
			makeFixtureAssets(".svelte-kit"),
		);
	}

	try {
		return editorConfig(
			mode,
			false,
			loadLocalGameAssets(process.env["STARDEW_RESOURCE_PATH"]),
		);
	} catch (cause) {
		// Svelte's language tools also resolve the serve config. Give them a
		// complete fixture config and report the missing export when a dev
		// server actually starts.
		const { makeFixtureAssets } =
			await import("./tests/helpers/fixture-assets.ts");
		const assets = makeFixtureAssets(".svelte-kit");
		const config = editorConfig(mode, true, undefined, assets);
		const error =
			cause instanceof Error
				? cause
				: new Error("Could not load the local game export.", { cause });
		return {
			...config,
			plugins: [
				...(config.plugins ?? []),
				{
					name: "require-local-game-export",
					configureServer() {
						// A failed restart never reaches the replacement’s close hook.
						releaseStagedAssets(assets);
						throw error;
					},
				},
			],
		};
	}
});
