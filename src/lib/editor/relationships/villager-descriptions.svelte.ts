import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

type Names = Readonly<Record<string, string>>;
export class VillagerDescriptions {
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		// Keep the original wiki introductions for untranslated villagers.
		this.#resource = new LocalizedResource<ReadonlyMap<string, string>>(
			language,
			(locale) =>
				locale === "en"
					? Promise.resolve(new Map<string, string>())
					: import(`./translations/${locale}.json`).then(
							(catalog: { default: Names }) =>
								new Map(Object.entries(catalog.default)),
						),
		);
	}

	get promise() {
		return this.#resource.promise;
	}
}
