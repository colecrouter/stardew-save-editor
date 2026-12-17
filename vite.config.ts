import { defineConfig } from "vite-plus";

import { appConfig } from "./config/app.ts";
import { fmt } from "./config/format.ts";
import { lintPolicy } from "./config/lint.ts";
import { run } from "./config/tasks.ts";
import { test } from "./config/test.ts";

// Share tooling across every mode while the app selects its assets and plugins.
export default defineConfig(async (env) => ({
	...(await appConfig(env)),
	fmt,
	lint: lintPolicy,
	run,
	test,
}));
