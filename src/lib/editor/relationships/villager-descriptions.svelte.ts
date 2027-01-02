import type { EditorLocale } from "$lib/i18n/languages.ts";

type Names = Readonly<Record<string, string>>;
export class VillagerDescriptions {
	constructor(private readonly language: { readonly current: EditorLocale }) {}
	// Keep the original wiki introductions for untranslated villagers.
	readonly promise = $derived.by(() => {
		const locale = this.language.current;
		if (locale === "en") return Promise.resolve(new Map<string, string>());
		return import(`./translations/${locale}.json`)
			.then(
				(catalog: { default: Names }) =>
					new Map(Object.entries(catalog.default)),
			)
			.catch(() => new Map<string, string>());
	});
}
