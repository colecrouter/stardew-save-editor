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
// The placement palette indexes internal names, never saved custom labels.
export function materials(names: Names) {
	const index = new Map<string, string>();
	for (const [key, value] of Object.entries(names)) {
		const name = key.split("\t")[2];
		if (name !== undefined) index.set(name, value);
	}
	return index;
}
// Only translated products replace recipe names. Match qualified IDs.
export function recipeNames(language: EditorLocale, items: Names) {
	const index = new Map<string, string>();
	if (language !== "en") {
		for (const [key, label] of Object.entries(items)) {
			const [family, id] = key.split("\t");
			if (family === "Object") index.set(`(O)${id}`, label);
			if (family === "BigCraftable") index.set(`(BC)${id}`, label);
		}
	}
	return index;
}
