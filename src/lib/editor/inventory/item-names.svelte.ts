import type { EditorLocale } from "$lib/i18n/languages.ts";
import { ResourceRequest } from "$lib/shared/resource-request.ts";

type ItemText = Readonly<Record<string, string>>;

// Vite expands the filename against the catalog directory. The browser caches each module.
// The build validates the string table before Vite bundles each JSON module.
function load(language: EditorLocale) {
	return import(`$catalogs/item-names-${language}.json`).then(
		(catalog: { default: ItemText }) => catalog.default,
	);
}

// Keep official English labels available for recognizing customized save names.
export const englishItemNames = new ResourceRequest(() => load("en"));

export class ItemNames {
	constructor(private readonly language: { readonly current: EditorLocale }) {}
	readonly promise = $derived.by(() => {
		const current = this.language.current;
		// Saved labels remain usable if either or both downloads fail.
		const base = englishItemNames.promise.catch((): ItemText => ({}));
		if (current === "en") return base;
		return Promise.all([base, load(current).catch((): ItemText => ({}))]).then(
			([english, translated]) => ({ ...english, ...translated }),
		);
	});
}

// Saved labels can use the internal name or the official English name.
// Keep custom text intact even when its item ID matches a vanilla record.
export function displayItemName(
	item: { name: string; descriptionKey?: string | undefined },
	names: ItemText,
	english: ItemText | undefined = englishItemNames.ready,
) {
	const key = item.descriptionKey;
	if (key === undefined) return item.name;
	const translated = names[key];
	if (translated === undefined) return item.name;

	// Older notes can carry their number in the saved name. Translate the
	// base label while keeping that identifier visible and out of the catalog.
	if (key === "Object\t79\tSecret Note") {
		const numbered = /^Secret Note(\s*#\s*\d+)$/.exec(item.name);
		if (numbered) return translated + (numbered[1] ?? "");
	}

	return key.endsWith(`\t${item.name}`) || english?.[key] === item.name
		? translated
		: item.name;
}
