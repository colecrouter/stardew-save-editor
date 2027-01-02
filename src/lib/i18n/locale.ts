import { type EditorLocale, languages } from "./languages.ts";

export function editorLocale(
	preference: string | null,
	browserLanguages: readonly string[],
): EditorLocale {
	// Only an explicit choice survives a change in browser preferences.
	const saved = languages.find((code) => code === preference);
	if (saved !== undefined) return saved;
	for (const tag of browserLanguages) {
		// Browser order matters. Match regional variants to a reviewed base language.
		try {
			const base = new Intl.Locale(tag).language;
			const supported = languages.find((code) => code === base);
			if (supported !== undefined) return supported;
		} catch {
			// A malformed tag shouldn't hide a later supported language.
		}
	}
	return "en";
}
