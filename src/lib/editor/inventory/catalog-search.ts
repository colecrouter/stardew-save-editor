import type { CatalogChoice } from "./item-construction.svelte.ts";

/** Match names and qualified/unqualified IDs; exact matches precede broad browsing. */
export function searchCatalogChoices(
	query: string,
	kind: string,
	entries: readonly CatalogChoice[],
	names: Readonly<Record<string, string>> = {},
): readonly CatalogChoice[] {
	// Keep internal names searchable alongside localized labels.
	const label = (entry: CatalogChoice) =>
		names[entry.descriptionKey] ?? entry.name;
	// Use the browser's regional collation for browsing and keep internal IDs searchable.
	const compare = new Intl.Collator();
	const search = query.trim().toLowerCase();
	return entries
		.filter(
			(entry) =>
				(kind === "all" || entry.kind === kind) &&
				(!(search !== "") ||
					label(entry).toLowerCase().includes(search) ||
					entry.id.toLowerCase().includes(search) ||
					entry.qualifiedId.toLowerCase() === search ||
					entry.qualifiedId.replace(/^\([^)]*\)/, "").toLowerCase() === search),
		)
		.sort((a, b) => {
			const rank = (entry: CatalogChoice) =>
				entry.qualifiedId.toLowerCase() === search ||
				entry.qualifiedId.replace(/^\([^)]*\)/, "").toLowerCase() === search ||
				label(entry).toLowerCase() === search ||
				entry.id.toLowerCase() === search
					? 0
					: label(entry).toLowerCase().startsWith(search) ||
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
