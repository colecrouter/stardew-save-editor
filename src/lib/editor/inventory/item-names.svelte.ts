import type { EditorLocale } from "$lib/i18n/languages.ts";
import { LocalizedResource } from "$lib/shared/localized-resource.svelte.ts";

type ItemText = Readonly<Record<string, string>>;

export class ItemNames {
	readonly #resource;

	constructor(language: { readonly current: EditorLocale }) {
		// Keep each downloaded language separate and retain load failures for callers.
		this.#resource = new LocalizedResource<ItemText>(
			language,
			(locale) =>
				import(`$catalogs/item-names-${locale}.json`).then(
					(catalog: { default: ItemText }) => catalog.default,
				),
		);
	}

	get promise() {
		return this.#resource.promise;
	}
}

// Saved names are internal identifiers. The resolved catalog key determines
// the label even when an item's internal and displayed names differ.
export function displayItemName(
	item: {
		name: string;
		descriptionKey?: string | undefined;
		displayNameFormat?: string | undefined;
	},
	names: ItemText,
) {
	const format = item.displayNameFormat;
	// Plain overrides are literal. Never expose unevaluated game tokens to players.
	if (
		format !== undefined &&
		format.trim() !== "" &&
		!format.includes("[") &&
		!format.includes("%")
	)
		return format;
	const key = item.descriptionKey;
	if (key === undefined) return item.name;
	const translated = names[key];
	if (translated === undefined) return item.name;

	// Older notes can carry their number in the saved name. Translate the
	// base label while keeping that identifier visible and out of the catalog.
	if (
		key === "Object\t79\tSecret Note" ||
		key === "Object\t842\tJournal Scrap"
	) {
		const numbered = /(\s*#\s*\d+)$/.exec(item.name);
		if (numbered) return translated + (numbered[1] ?? "");
	}

	return translated;
}
