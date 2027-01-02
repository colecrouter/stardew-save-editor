import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

type ItemText = Readonly<Record<string, string>>;

export class ItemDescriptions {
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		// Validation guarantees a complete table. Let the existing resource view
		// report download failures and retry without requesting another language.
		this.#resource = new LocalizedResource(language, (locale) =>
			import(`$catalogs/item-descriptions-${locale}.json`).then(
				(catalog: { default: ItemText }): ReadonlyMap<string, string> =>
					new Map(Object.entries(catalog.default)),
			),
		);
	}

	get promise() {
		return this.#resource.promise;
	}
}
