import type { InventoryView } from "../../inventory/inventory-views.ts";
import { itemDescriptionKey } from "../../inventory/item-description-key.ts";
import { displayItemName } from "../../inventory/item-names.svelte.ts";
import { locationLabel } from "../../locations/i18n/labels.svelte.ts";
import type { StorageAddress } from "../storage-address.ts";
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
		: locationLabel(location, places);
}

// Resolve only the game IDs. A custom location or a building segment
// remains literal even when its text is a valid location key.
function storageLocation(address: StorageAddress, places: Names) {
	return address.parts
		.map((part) => {
			if ("missing" in part) return labels.unknown;
			if ("custom" in part) return part.custom;
			return locationLabel(part.id, places);
		})
		.join(" / ");
}

// History snapshots and the live panel use the same display rules. The
// formatter does not need item slots or the ability to modify the chest.
export function storageOwnerName(
	owner: {
		name: string;
		address?: StorageAddress | undefined;
		storage?: Pick<StorageCapabilities, "source" | "typeId"> | undefined;
	},
	names: Names,
	places: Names,
) {
	const { address } = owner;
	if (!address) return owner.name;
	const location = storageLocation(address, places);
	if (owner.storage?.source === "fridge") return `${location} - Fridge`;
	const type = storageTypes.find(
		(entry) => entry.itemId === owner.storage?.typeId,
	);
	// Player and machine labels are literal. Only a built-in type with
	// its original name can use the game's translated display name.
	const name =
		type && address.name === type.name
			? storageTypeName(type, names)
			: address.name;
	return `${location} - ${name}${address.tile}`;
}

// Preserve identity when the original name is already suitable for display.
export function storageOwner(
	owner: InventoryView,
	names: Names,
	places: Names,
) {
	const name = storageOwnerName(owner, names, places);
	const location = owner.address
		? storageLocation(owner.address, places)
		: owner.location;
	return name === owner.name && location === owner.location
		? owner
		: { ...owner, name, location };
}
