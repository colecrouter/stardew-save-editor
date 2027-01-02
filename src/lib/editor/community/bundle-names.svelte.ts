import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

type Names = Readonly<Record<string, string>>;
export class BundleNames {
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		// English bundle definitions already carry the source names.
		this.#resource = new LocalizedResource<Names>(
			language,
			(locale) =>
				locale === "en"
					? Promise.resolve<Names>({})
					: import(`$catalogs/bundle-names-${locale}.json`).then(
							(catalog: { default: Names }) => catalog.default,
						),
		);
	}

	get promise() {
		return this.#resource.promise;
	}
}
