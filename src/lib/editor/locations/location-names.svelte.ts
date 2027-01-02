import type { EditorLocale } from "$lib/i18n/languages.ts";

type Names = Readonly<Record<string, string>>;
export class LocationNames {
	constructor(private readonly language: { readonly current: EditorLocale }) {}
	// The removal summary joins translated nouns with a conjunction in the same language.
	readonly removalList = $derived.by(
		() => new Intl.ListFormat(this.language.current),
	);

	// Both languages have complete tables. Saved IDs survive a failed download.
	readonly promise = $derived.by(() => {
		const locale = this.language.current;

		return import(`$catalogs/location-names-${locale}.json`)
			.then((catalog: { default: Names }) => catalog.default)
			.catch((): Names => ({}));
	});
}
// Only exact vanilla IDs are safe to resolve. A mod or player can supply
// arbitrary names, including inherited JavaScript property names.
export function displayLocationName(id: string, names: Names): string {
	return Object.hasOwn(names, id) ? (names[id] ?? id) : id;
}
