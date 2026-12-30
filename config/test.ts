import { playwright } from "@vitest/browser-playwright";
import type { ViteUserConfig } from "vite-plus";
import { configDefaults, type UserWorkspaceConfig } from "vitest/config";

import {
	readSaveWorkerTransfers,
	trackSaveWorkerTransfers,
} from "../tests/helpers/save-worker-command.ts";
import { testTimeouts } from "../tests/helpers/timeouts.ts";

// Keep the CPU-relative defaults while allowing reproducible per-project benchmarks.
function workerLimit(variable: string, fallback: `${number}%`) {
	const override = process.env[variable];
	if (override === undefined) return fallback;
	const limit = Number(override);
	if (!Number.isSafeInteger(limit) || limit < 1)
		throw new Error(`${variable} must be a positive integer`);
	return limit;
}

const NODE_WORKERS = workerLimit("STARDEW_TEST_NODE_WORKERS", "50%");
const BROWSER_WORKERS = workerLimit("STARDEW_TEST_BROWSER_WORKERS", "25%");

// Run component and native worker tests in the same Chromium harness.
const browserProject = (tests: NonNullable<UserWorkspaceConfig["test"]>) =>
	({
		extends: true,
		resolve: { conditions: ["browser"] },
		test: {
			...tests,
			setupFiles: [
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
				commands: {
					readSaveWorkerTransfers,
					trackSaveWorkerTransfers,
				},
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
				setupFiles: ["./tests/helpers/setup-projections.ts"],
				maxWorkers: NODE_WORKERS,
				environment: "node",
				// Keep rendering tests in the Svelte project and preserve runner exclusions.
				exclude: [...configDefaults.exclude, "**/*.svelte.test.ts"],
			},
		},
		browserProject({
			name: "browser",
			maxWorkers: BROWSER_WORKERS,
			// Vitest requires identical worker limits within a group. Running
			// Chromium after Node also bounds their combined resource use.
			sequence: { groupOrder: 1 },
			include: ["**/*.svelte.test.ts"],
		}),
	],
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
