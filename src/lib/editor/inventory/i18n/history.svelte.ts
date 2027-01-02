import type { Resources } from "../../resources.svelte.ts";
import type {
	InventoryReviewChange,
	InventoryReviewFields,
	ReviewPosition,
} from "../../review/review-inventory.ts";
import type { ReviewRow } from "../../review/review-presentation.ts";
import { storageOwnerName } from "../../storage/i18n/labels.svelte.ts";
import type {
	InventoryPosition,
	InventoryReview,
	ReviewOwner,
} from "../inventory-review.ts";
import { displayItemName } from "../item-names.svelte.ts";
import {
	equipmentLabel,
	inventoryFieldLabels,
	qualityLabel,
} from "./labels.svelte.ts";
import { propertyCaption, propertyOptions } from "./properties.svelte.ts";

type InventoryNames = Awaited<Resources["inventoryNames"]>;
export type Names = Parameters<typeof displayItemName>[1];
const labels = $derived({
	absent: "Not present",
	unknown: "Unknown item",
	location: "Location",
	yes: "Yes",
	no: "No",
	unavailable: "Quantity unavailable",
});

// Resolve against the active language at display time, including when the
// same receipt is used outside Review for an Undo or Redo notice.

function ownerLabel(owner: ReviewOwner, names: InventoryNames) {
	return typeof owner === "string"
		? owner
		: storageOwnerName(owner, names.items, names.places);
}

// History records zero-based positions, including equipment keys that cannot
// be inferred from the item's current location after a swap.
function position(
	{ owner: captured, slot }: InventoryPosition,
	names: InventoryNames,
	backpack = false,
) {
	const owner = ownerLabel(captured, names);
	if (typeof slot !== "number")
		return /* @wc-include */ `${owner} · ${equipmentLabel(slot)}`;
	return backpack
		? `${owner} · Backpack · Slot ${slot + 1}`
		: `${owner} · Slot ${slot + 1}`;
}

type Field = keyof InventoryReviewFields;
function caption(field: Field) {
	return field === "quantity" || field === "quality"
		? inventoryFieldLabels()[field]
		: propertyCaption(field);
}

// Preserve unfamiliar imported numbers and option values in the comparison.
function valueLabel(field: Field, value: string | number | boolean | null) {
	if (value === null) return "—";
	if (typeof value === "boolean") return value ? labels.yes : labels.no;
	if (field === "quality") {
		if (value === 0 || value === 1 || value === 2 || value === 4)
			return qualityLabel(value);
		return `Custom quality ${value}`;
	}
	if (field === "trinket:type" || field === "trinket:variant")
		return (
			propertyOptions(field).find((option) => option.value === value)?.label ??
			String(value)
		);
	return String(value);
}

export function inventoryHistory(
	edit: InventoryReview,
	names: InventoryNames,
): string {
	switch (edit.kind) {
		case "inventory-field": {
			const field = edit.property === "stack" ? "quantity" : edit.property;
			const name = displayItemName(edit, names.items);
			const item = name.length > 0 ? name : labels.unknown;
			return /* @wc-include */ `${ownerLabel(edit.owner, names)}: ${item} · ${caption(field)}: ${valueLabel(field, edit.value)}`;
		}
		case "item-place":
			return `Add item to ${position(edit.position, names)}`;
		case "item-remove":
			return `Remove item from ${position(edit.position, names)}`;
		case "item-stack":
			return `Set stack size in ${position(edit.position, names)}`;
		case "move":
			return `Move item from ${position(edit.from, names)} to ${position(edit.to, names)}`;
		case "swap":
			return `Swap items between ${position(edit.from, names)} and ${position(edit.to, names)}`;
		case "inventory-organize":
			return `Organize ${ownerLabel(edit.owner, names)}`;
		case "reorder":
			return `Reorder ${ownerLabel(edit.owner, names)}'s backpack`;
		case "inventory-transfer":
			return edit.count === 1
				? `Transfer one item to ${ownerLabel(edit.owner, names)}`
				: `Transfer ${edit.count} items to ${ownerLabel(edit.owner, names)}`;
		case "chest-type":
			return `Change container to ${displayItemName(edit, names.items)}`;
		case "storage-quality": {
			const quality = valueLabel("quality", edit.quality);
			return edit.count === 1
				? `Set quality of one stored item to ${quality}`
				: `Set quality of ${edit.count} stored items to ${quality}`;
		}
	}
}

function locationLabel(place: ReviewPosition, names: InventoryNames) {
	return position(place, names, place.backpack);
}
function amount(quantity: number | null, quality: number | null) {
	const count = quantity === null ? labels.unavailable : String(quantity);
	return quality === null || quality === 0
		? count
		: `${count} · ${valueLabel("quality", quality)} quality`;
}

// Project the final comparison separately from the original command log.
export function inventoryRow(
	change: InventoryReviewChange,
	names: InventoryNames,
): ReviewRow {
	const label = displayItemName(
		{
			name: change.item.name,
			displayNameFormat: change.displayNameFormat,
			descriptionKey: change.descriptionKey,
		},
		names.items,
	);
	const location = locationLabel(change.position, names);
	switch (change._tag) {
		case /* @wc-ignore */ "ItemAdded":
			return {
				label,
				context: `Added · ${location}`,
				before: labels.absent,
				after: amount(change.quantity, change.quality),
			};
		case /* @wc-ignore */ "ItemRemoved":
			return {
				label,
				context: `Removed · ${location}`,
				before: amount(change.quantity, change.quality),
				after: labels.absent,
			};
		case /* @wc-ignore */ "ItemMoved":
			return {
				label,
				context: labels.location,
				before: locationLabel(change.origin, names),
				after: location,
			};
		case /* @wc-ignore */ "ItemFieldChanged":
			return {
				label: /* @wc-include */ `${label} · ${caption(change.field)}`,
				context: location,
				before: valueLabel(change.field, change.before),
				after: valueLabel(change.field, change.after),
			};
	}
}
