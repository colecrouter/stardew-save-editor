import { configure } from "@testing-library/svelte";

import { activeLanguage } from "$lib/i18n/language.svelte.ts";

import { testTimeouts } from "./timeouts.ts";

// Existing Testing Library tests and native browser assertions use one retry
// budget. This covers waitFor and findBy queries without per-call options.
configure({ asyncUtilTimeout: testTimeouts.assertion });

// Standalone components bypass the root layout. Load only their initial locale.
await activeLanguage.activate("en");
