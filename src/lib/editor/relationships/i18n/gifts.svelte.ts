import type { LovedGift } from "../relationship-gifts.ts";

// Keep static captions reactive when the language changes.
const labels = $derived({ anyBook: "Any book" });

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
