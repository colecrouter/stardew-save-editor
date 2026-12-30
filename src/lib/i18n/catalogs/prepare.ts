import type { EditorLocale } from "../languages.ts";

// Discover tracked feature loaders, never obsolete proxies left in the
// generator cache. Only their selected language modules are downloaded.
const features = import.meta.glob<(language: EditorLocale) => Promise<void>>(
	"./*.loader.svelte.ts",
	{ eager: true, import: "prepare" },
);

export async function prepareLanguage(language: EditorLocale) {
	await Promise.all(
		Object.values(features).map((prepare) => prepare(language)),
	);
}
