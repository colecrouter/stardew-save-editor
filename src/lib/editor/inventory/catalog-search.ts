import type { CatalogChoice } from "./item-construction.svelte.ts";

/** Match names and qualified/unqualified IDs; exact matches precede broad browsing. */
export function searchCatalogChoices(
	query: string,
	kind: string,
	entries: readonly CatalogChoice[],
): readonly CatalogChoice[] {
	const search = query.trim().toLowerCase();
	return entries
		.filter(
			(entry) =>
				(kind === "all" || entry.kind === kind) &&
				(!(search !== "") ||
					entry.name.toLowerCase().includes(search) ||
					entry.id.toLowerCase().includes(search) ||
					entry.qualifiedId.toLowerCase() === search ||
					entry.qualifiedId.replace(/^\([^)]*\)/, "").toLowerCase() === search),
		)
		.sort((a, b) => {
			const rank = (entry: CatalogChoice) =>
				entry.qualifiedId.toLowerCase() === search ||
				entry.qualifiedId.replace(/^\([^)]*\)/, "").toLowerCase() === search ||
				entry.name.toLowerCase() === search ||
				entry.id.toLowerCase() === search
					? 0
					: entry.name.toLowerCase().startsWith(search)
						? 1
						: 2;
			// Resolve ties explicitly: zero means the next comparison owns ordering,
			// while either sign must retain its original sort direction.
			const rankOrder = rank(a) - rank(b);
			if (rankOrder !== 0) return rankOrder;
			const nameOrder = a.name.localeCompare(b.name);
			return nameOrder !== 0 ? nameOrder : a.id.localeCompare(b.id);
		});
}
