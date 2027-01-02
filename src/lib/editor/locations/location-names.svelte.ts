import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

type Names = Readonly<Record<string, string>>;
export class LocationNames {
	readonly #language;
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		this.#language = language;
		// Both languages have complete tables. Saved IDs survive a failed download
		// while leaving the failed locale eligible for retry.
		this.#resource = new LocalizedResource<Names>(
			language,
			(locale) =>
				import(`$catalogs/location-names-${locale}.json`).then(
					(catalog: { default: Names }) => catalog.default,
				),
		);
	}
	// The removal summary joins translated nouns with a conjunction in the same language.
	readonly removalList = $derived.by(
		() => new Intl.ListFormat(this.#language.current),
	);

	get promise() {
		return this.#resource.promise;
	}

	retry() {
		this.#resource.retry();
	}
}
// Only exact vanilla IDs are safe to resolve. A mod or player can supply
// arbitrary names, including inherited JavaScript property names.
export function displayLocationName(id: string, names: Names): string {
	return Object.hasOwn(names, id) ? (names[id] ?? id) : id;
}
