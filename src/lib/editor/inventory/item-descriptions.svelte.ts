import type { EditorLocale } from "$lib/i18n/languages.ts";

type ItemText = Readonly<Record<string, string>>;

export class ItemDescriptions {
	constructor(private readonly language: { readonly current: EditorLocale }) {}

	// Validation guarantees a complete table. Let the existing resource view
	// report download failures instead of requesting another language.
	readonly promise = $derived.by(() =>
		import(`$catalogs/item-descriptions-${this.language.current}.json`).then(
			(catalog: { default: ItemText }): ReadonlyMap<string, string> =>
				new Map(Object.entries(catalog.default)),
		),
	);
}
