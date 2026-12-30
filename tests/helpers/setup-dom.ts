import { configure } from "@testing-library/svelte";

import { prepareLanguage } from "$lib/i18n/catalogs/prepare.ts";
import { languages } from "$lib/i18n/languages.ts";

import { testTimeouts } from "./timeouts.ts";

// Existing Testing Library tests and native browser assertions use one retry
// budget. This covers waitFor and findBy queries without per-call options.
configure({ asyncUtilTimeout: testTimeouts.assertion });

// Isolated components bypass the app layout and switch stores synchronously.
await Promise.all(languages.map(prepareLanguage));
