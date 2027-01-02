import type { EditorLocale } from "$lib/i18n/languages.ts";

type Names = Readonly<Record<string, string>>;

// Gift group members use display names with spaces instead of internal IDs.
export function giftNames(names: Names) {
	const index = new Map<string, string>();
	for (const [key, label] of Object.entries(names)) {
		const [type, , id] = key.split("\t");
		if (id === undefined) continue;
		if (type === "Object") index.set(id.replaceAll("_", " "), label);
		if (type === "Trinket")
			index.set(id.replace(/([a-z])([A-Z])/g, "$1 $2"), label);
	}
	return index;
}

// Placement and recipe outputs carry a game ID, but no flavor. Omit IDs
// shared by multiple products so callers keep their own fallback instead
// of picking an arbitrary flavor based on the catalog's iteration order.
function productNames(names: Names, includeFurniture: boolean) {
	const index = new Map<string, string>();
	const ambiguous = new Set<string>();
	for (const [key, label] of Object.entries(names)) {
		const [family, id] = key.split("\t");
		if (id === undefined) continue;
		let qualified: string;
		if (family === "Object") qualified = `(O)${id}`;
		else if (family === "BigCraftable") qualified = `(BC)${id}`;
		else if (family === "Furniture" && includeFurniture) qualified = `(F)${id}`;
		else continue;
		if (index.has(qualified)) ambiguous.add(qualified);
		else index.set(qualified, label);
	}
	for (const id of ambiguous) index.delete(id);
	return index;
}

export function materials(names: Names) {
	return productNames(names, true);
}

// English recipe names can differ from the products they make.
export function recipeNames(language: EditorLocale, items: Names) {
	return language === "en"
		? new Map<string, string>()
		: productNames(items, false);
}
