import type { ResolvedPathname } from "$app/types";

import { type EditorLocale, languages } from "./languages.ts";

// Kit exposes read-only page URLs. Locale resolution only needs to read one parameter.
type LocaleUrl = { searchParams: Pick<URLSearchParams, "get"> };

function supportedLocale(value: string | null): EditorLocale | undefined {
	return languages.find((language) => language === value);
}

export function editorLocale(
	url: LocaleUrl,
	browserLanguages: readonly string[],
): EditorLocale {
	// An explicit supported URL choice wins. Regional browser tags can
	// use the base catalog when we have no regional translation.
	const explicit = supportedLocale(url.searchParams.get("lang"));
	if (explicit !== undefined) return explicit;
	for (const language of browserLanguages) {
		const match = supportedLocale(new Intl.Locale(language).language);
		if (match !== undefined) return match;
	}
	return "en";
}

export function withEditorLocale(
	path: ResolvedPathname,
	url: LocaleUrl,
): string {
	// Keep explicit choices across panels and leave browser-inferred URLs bare.
	const explicit = supportedLocale(url.searchParams.get("lang"));
	return explicit !== undefined ? `${path}?lang=${explicit}` : path;
}
