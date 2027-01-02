import { expect, it } from "vitest";
import type { Runtime } from "wuchale/runtime";

import { activeLanguage } from "$lib/i18n/language.svelte.ts";

it("registers every feature before navigation and reuses imported catalogs on return", async () => {
	// The browser setup has already activated English. Discover loaders lazily
	// so the test itself cannot register a missing adapter before that first load.
	const loaders = import.meta.glob<{ getRuntime: () => Runtime }>(
		"../../src/lib/i18n/catalogs/*.loader.svelte.js",
	);
	const sources = import.meta.glob("../../src/lib/i18n/catalogs/*/en.po", {
		query: "?raw",
	});
	const features = Object.keys(sources).map((path) =>
		path.replace("/en.po", ".loader.svelte.js"),
	);
	expect(features.length).toBeGreaterThan(0);
	expect(Object.keys(loaders).sort()).toEqual(features.sort());
	const modules = await Promise.all(
		Object.values(loaders).map((load) => load()),
	);
	const english = modules.map(({ getRuntime }) => getRuntime());
	for (const runtime of english) expect(runtime.l).toBe("en");
	try {
		await activeLanguage.activate("fr");
		for (const { getRuntime } of modules) expect(getRuntime().l).toBe("fr");
	} finally {
		await activeLanguage.activate("en");
	}
	// Wuchale recreates the runtime, while dynamic import caches its catalog.
	modules.forEach(({ getRuntime }, i) => {
		expect(getRuntime().l).toBe("en");
		expect(getRuntime()._).toBe(english[i]?._);
	});
});
