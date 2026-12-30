import { derived } from "svelte/store";

import { itemNames } from "../../inventory/item-names.ts";
import type { LovedGift } from "../relationship-gifts.ts";

// Keep static captions reactive when the language changes.
const labels = $derived({ anyBook: "Any book" });

// The generated taste list spaces book IDs and uses readable trinket names.
// Index the corresponding game keys once per catalog, including group members
// that have no individual artwork or metadata in the recommendation.
export const giftNames = derived(itemNames.app, (names) => {
	const index = new Map<string, string>();
	for (const [key, label] of Object.entries(names)) {
		const [type, , id] = key.split("\t");
		if (id === undefined) continue;
		if (type === /* @wc-ignore */ "Object")
			index.set(id.replaceAll("_", " "), label);
		if (type === /* @wc-ignore */ "Trinket")
			index.set(id.replace(/([a-z])([A-Z])/g, "$1 $2"), label);
	}
	return index;
});
export function giftName(name: string, names: ReadonlyMap<string, string>) {
	if (name === /* @wc-ignore */ "Any book") return labels.anyBook;
	return names.get(name) ?? name;
}
export function giftTooltip(
	gift: LovedGift,
	names: ReadonlyMap<string, string>,
) {
	const title = giftName(gift.name, names);
	if (!gift.grouped) return title;
	const items = gift.matchingNames
		.map((item) => giftName(item, names))
		.join(", ");
	return /* @wc-include */ `${title}: ${items}`;
}
