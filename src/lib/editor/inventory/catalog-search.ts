import type { CatalogChoice } from "./item-construction.svelte.ts";

/** Match names and qualified/unqualified IDs; exact matches precede broad browsing. */
export function searchCatalogChoices(
	query: string,
	kind: string,
	entries: readonly CatalogChoice[],
	names: Readonly<Record<string, string>> = {},
	language?: string,
	englishNames: Readonly<Record<string, string>> = {},
): readonly CatalogChoice[] {
	// Keep internal names searchable for English guides and saved IDs.
	const label = (entry: CatalogChoice) =>
		names[entry.descriptionKey] ?? entry.name;
	// Official English names can differ from the stable catalog ID.
	const english = (entry: CatalogChoice) =>
		englishNames[entry.descriptionKey] ?? entry.name;
	const compare = new Intl.Collator(language);
	const search = query.trim().toLowerCase();
	return entries
		.filter(
			(entry) =>
				(kind === "all" || entry.kind === kind) &&
				(!(search !== "") ||
					label(entry).toLowerCase().includes(search) ||
					english(entry).toLowerCase().includes(search) ||
					entry.id.toLowerCase().includes(search) ||
					entry.qualifiedId.toLowerCase() === search ||
					entry.qualifiedId.replace(/^\([^)]*\)/, "").toLowerCase() === search),
		)
		.sort((a, b) => {
			const rank = (entry: CatalogChoice) =>
				entry.qualifiedId.toLowerCase() === search ||
				entry.qualifiedId.replace(/^\([^)]*\)/, "").toLowerCase() === search ||
				label(entry).toLowerCase() === search ||
				english(entry).toLowerCase() === search ||
				entry.id.toLowerCase() === search
					? 0
					: label(entry).toLowerCase().startsWith(search) ||
						  english(entry).toLowerCase().startsWith(search) ||
						  entry.id.toLowerCase().startsWith(search)
						? 1
						: 2;
			// Resolve ties explicitly: zero means the next comparison owns ordering,
			// while either sign must retain its original sort direction.
			const rankOrder = rank(a) - rank(b);
			if (rankOrder !== 0) return rankOrder;
			const nameOrder = compare.compare(label(a), label(b));
			return nameOrder !== 0 ? nameOrder : a.id.localeCompare(b.id);
		});
}
