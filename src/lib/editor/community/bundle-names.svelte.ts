import type { EditorLocale } from "$lib/i18n/languages.ts";

type Names = Readonly<Record<string, string>>;
export class BundleNames {
	constructor(private readonly language: { readonly current: EditorLocale }) {}
	// English bundle definitions already carry the source names.
	readonly promise = $derived.by(() => {
		const locale = this.language.current;
		if (locale === "en") return Promise.resolve<Names>({});
		return import(`$catalogs/bundle-names-${locale}.json`)
			.then((catalog: { default: Names }) => catalog.default)
			.catch((): Names => ({}));
	});
}
