import type { InventoryView } from "../../inventory/inventory-views.ts";
import { itemDescriptionKey } from "../../inventory/item-description-key.ts";
import { displayItemName } from "../../inventory/item-names.svelte.ts";
import { locationPathLabel } from "../../locations/i18n/labels.svelte.ts";
import { type StorageCapabilities, storageTypes } from "../storage-policy.ts";

type Names = Parameters<typeof displayItemName>[1];

// Use the same game catalog for conversion choices and placed containers.
export function storageTypeName(
	type: (typeof storageTypes)[number],
	names: Names,
) {
	return displayItemName(
		{
			name: type.name,
			descriptionKey: itemDescriptionKey({
				_type: /* @wc-ignore */ "BigCraftable",
				_key: type.itemId,
				name: type.name,
			}),
		},
		names,
	);
}

// Keep the original location key for filtering, even across language changes.
const labels = $derived({
	unknown: "Unknown location",
	/* @wc-context: Storage location filter */
	location: "Location",
});
export function locationCaption() {
	return labels.location;
}

export function locationName(location: string | undefined, places: Names) {
	return location === undefined ||
		location === /* @wc-ignore */ "Unknown location"
		? labels.unknown
		: locationPathLabel(location, places);
}

// History snapshots and the live panel use the same display rules. The
// formatter does not need item slots or the ability to modify the chest.
export function storageOwnerName(
	owner: {
		name: string;
		location?: string | undefined;
		tile?: string | undefined;
		storage?: Pick<StorageCapabilities, "source" | "typeId"> | undefined;
	},
	names: Names,
	places: Names,
) {
	if (owner.location === undefined || owner.tile === undefined)
		return owner.name;
	const location = locationName(owner.location, places);
	if (owner.storage?.source === "fridge") return `${location} - Fridge`;
	const type = storageTypes.find(
		(entry) => entry.itemId === owner.storage?.typeId,
	);
	if (!type || owner.name !== `${owner.location} - ${type.name}${owner.tile}`) {
		// The storage projection prefixes custom labels with the location too.
		// Replace that exact prefix only, leaving the saved suffix untouched.
		const prefix = `${owner.location} - `;
		return owner.name.startsWith(prefix)
			? `${location} - ${owner.name.slice(prefix.length)}`
			: owner.name;
	}
	const name = storageTypeName(type, names);
	return `${location} - ${name}${owner.tile}`;
}

// Preserve identity when the original name is already suitable for display.
export function storageOwner(
	owner: InventoryView,
	names: Names,
	places: Names,
) {
	const name = storageOwnerName(owner, names, places);
	return name === owner.name ? owner : { ...owner, name };
}
