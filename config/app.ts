import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { sentrySvelteKit } from "@sentry/sveltekit/vite";
import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import legacy from "vite-plugin-sveltekit-legacy";
import type { ConfigEnv, ViteUserConfig } from "vite-plus";

import { loadLocalGameAssets } from "../tools/local-game-assets.mts";
import { resourceInputs } from "../tools/resource-inputs.mts";
import { releaseStagedAssets } from "../tools/staged-assets.mts";
import { testWorkspace } from "./test-workspace.ts";

const runningTests = (process.env["VITEST"] ?? "").length > 0;

const editorConfig = (
	mode: string,
	useFixtures: boolean,
	game?: ReturnType<typeof loadLocalGameAssets>,
	stagedAssets = game?.assets,
) =>
	({
		// Parallel browser runs must not replace each other's optimized dependency
		// URLs. Keep test caches with their process-owned Kit output; app caching stays
		// conventional for development and builds.
		cacheDir: runningTests
			? join(testWorkspace(), "cache")
			: "node_modules/.vite",
		// Forecast icons are bundled imports, so they need a stand-in at import
		// time. The fixture public tree handles the images served by URL.
		...(useFixtures
			? {
					resolve: {
						alias: [
							{
								find: /^\.\/weather\/[^/]+\.png$/,
								replacement: fileURLToPath(
									new URL("../tests/fixtures/weather.png", import.meta.url),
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
							? {
									authToken: "",
									telemetry: false,
									sourcemaps: { disable: true },
								}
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
				outDir: runningTests ? testWorkspace() : ".svelte-kit",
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
						// Allow the Steam CDN for achievement icons and keep other remote
						// hosts outside the image policy.
						"img-src": [
							"self",
							"data:",
							"blob:",
							"https://shared.fastly.steamstatic.com",
						],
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
	}) satisfies ViteUserConfig;

// Select the asset source before Kit resolves aliases and generates its manifest.
export async function appConfig({
	command,
	mode,
	isPreview,
}: ConfigEnv): Promise<ViteUserConfig> {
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
			await import("../tests/helpers/fixture-assets.ts");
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
			await import("../tests/helpers/fixture-assets.ts");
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
}
