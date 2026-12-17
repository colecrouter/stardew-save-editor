import { playwright } from "@vitest/browser-playwright";
import type { ViteUserConfig } from "vite-plus";
import { configDefaults, type UserWorkspaceConfig } from "vitest/config";

import { checkEditorRouting } from "../tests/helpers/editor-routing-command.ts";
import { testTimeouts } from "../tests/helpers/timeouts.ts";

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

export const test = {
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
} satisfies NonNullable<ViteUserConfig["test"]>;
