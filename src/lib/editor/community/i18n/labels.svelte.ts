import { derived, fromStore } from "svelte/store";

import { ObjectCategory } from "$lib/game/item-constants.ts";
import { activeLanguage } from "$lib/i18n/active-language.ts";

import { qualityLabel } from "../../inventory/i18n/labels.svelte.ts";
import { itemDescriptionKey } from "../../inventory/item-description-key.ts";
import type { ItemMetadata } from "../../inventory/item-metadata.ts";
import { displayItemName, itemNames } from "../../inventory/item-names.ts";
import { objectKey } from "../community-ingredients.ts";
import { CCRoom } from "../communityCenterData.ts";

// Bundle definitions store internal names. Keep custom names and unavailable
// translations visible verbatim, even while a French resource is loading.
type Names = Readonly<Record<string, string>>;
const language = fromStore(activeLanguage);
const names = fromStore(itemNames);
const bundles = fromStore(
	derived<typeof activeLanguage, Names>(
		activeLanguage,
		(locale, publish) => {
			publish({});
			if (locale !== "fr") return;
			let current = true;
			void import("$resources/bundle-names-fr")
				.then(({ default: table }) => {
					if (current) publish(table);
				})
				.catch(() => {
					/* The saved name is the fallback. */
				});
			return () => {
				current = false;
			};
		},
		{},
	),
);
export function bundleName(name: string) {
	const table = bundles.current;
	return Object.hasOwn(table, name) ? (table[name] ?? name) : name;
}
export function bundleItemName(item: Parameters<typeof displayItemName>[0]) {
	return displayItemName(item, names.current);
}
export function goldPrice(amount: number) {
	return /* @wc-include */ `${amount.toLocaleString(language.current)}g`;
}
export function bundleQuality(value: number) {
	return value === 0 || value === 1 || value === 2 || value === 4
		? qualityLabel(value)
		: `Custom quality ${value}`;
}

// Negative IDs describe eligible categories. A representative item's sprite
// does not mean the player has to donate that particular item.
const categories = $derived(
	new Map<number, string>([
		[ObjectCategory.Gem, "Any Gem"],
		[ObjectCategory.Vegetable, "Any Vegetable"],
		[ObjectCategory.Fish, "Any Fish"],
		[ObjectCategory.Egg, "Any Egg"],
		[ObjectCategory.Milk, "Any Milk"],
	]),
);
export function categoryName(id: string) {
	return categories.get(Number(id)) ?? `Any item in category ${id}`;
}
// Review retains the object's original name alongside its saved ID. Use
// the same key as the picker without keeping the full catalog in history.
export function reviewItemName(id: string, name: string | undefined) {
	if (/^-\d+$/.test(id)) return categoryName(id);
	if (name === undefined) return unknownItem(id);
	return bundleItemName({
		name,
		descriptionKey: itemDescriptionKey({
			_type: /* @wc-ignore */ "Object",
			_key: objectKey(id),
			name,
		}),
	});
}
export function ingredientLabel(
	id: string,
	objects: ItemMetadata["objects"] | undefined,
) {
	if (/^-\d+$/.test(id)) return categoryName(id);
	const key = objectKey(id);
	const object = objects?.get(key);
	return object
		? bundleItemName({
				name: object.name,
				descriptionKey: itemDescriptionKey(object),
			})
		: id;
}
const minimum = $derived(
	new Map<number, string>([
		[0, /* @wc-context: Minimum bundle item quality */ "Any"],
		[1, "Silver+"],
		[2, "Gold+"],
		[4, "Iridium"],
	]),
);
export function minimumQuality(value: number) {
	return minimum.get(value);
}

// The numeric room ID is shared with the Joja project for the same upgrade.
// Only its presentation varies across the two routes.
const rooms = $derived({
	[CCRoom.CraftsRoom]: {
		name: "Crafts Room",
		unlock: "Repair the bridge to the Quarry",
		project: "Bridge",
	},
	[CCRoom.Pantry]: {
		name: "Pantry",
		unlock: "Restore the Greenhouse",
		project: "Greenhouse",
	},
	[CCRoom.FishTank]: {
		name: "Fish Tank",
		unlock: "Remove the Glittering Boulder and unlock panning",
		project: "Panning",
	},
	[CCRoom.BoilerRoom]: {
		name: "Boiler Room",
		unlock: "Repair the minecarts",
		project: "Minecarts",
	},
	[CCRoom.BulletinBoard]: {
		name: "Bulletin Board",
		unlock: "Mark the Bulletin Board restored",
		note: "Friendship points are awarded when Lewis’s letter is read in game. This editor does not send that letter or award friendship.",
	},
	[CCRoom.Vault]: {
		name: "Vault",
		unlock: "Repair the bus to the Calico Desert",
		project: "Bus",
	},
	[CCRoom.AbandonedJojaMart]: {
		name: "Abandoned JojaMart",
		unlock: "Build the Movie Theater",
	},
} satisfies Record<
	CCRoom,
	{ name: string; project?: string; note?: string; unlock: string }
>);
export function roomCaption(id: number): {
	name: string;
	project?: string;
	note?: string;
	unlock: string;
} {
	const byId: Record<
		number,
		{ name: string; project?: string; note?: string; unlock: string }
	> = rooms;
	return byId[id] ?? { name: String(id), unlock: "" };
}
export function unknownBundle(id: number | undefined) {
	return id === undefined ? "Unknown bundle record" : `Unknown bundle ${id}`;
}
export function unknownItem(id: string) {
	return `Item ${id}`;
}
