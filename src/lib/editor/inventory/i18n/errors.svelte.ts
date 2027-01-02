import type { Resources } from "../../resources.svelte.ts";
import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import { storageOwnerName } from "../../storage/i18n/labels.svelte.ts";
import {
	BackpackItemInvalid,
	InventoryMutationError,
	type InventoryRestriction,
	ItemPropertyInvalid,
} from "../inventory-problem.ts";
import { equipmentLabel } from "./labels.svelte.ts";
// Project restrictions from the saved owner without persisting translated text.
const restrictions = $derived({
	unsupportedBackpack: "This backpack format is not supported.",
	ambiguousFarmer: "Farmer IDs are ambiguous.",
	ambiguousChest: "This chest's inventory identity is ambiguous.",
	junimo: "Junimo Chests use a shared inventory, which is not supported yet.",
	specialChest: "This special chest inventory is not supported.",
	globalChest: "This chest uses a shared or unsupported global inventory.",
	enricher: "This Enricher contains more than one fertilizer stack.",
} satisfies Record<InventoryRestriction, string>);
export function restrictionLabel(reason: InventoryRestriction) {
	return restrictions[reason];
}

// Let the session describe its own rejections. Unknown diagnostics stay
// intact even when their text happens to match Inventory copy.
export function inventoryFeedback(
	failure: { readonly message: string } | undefined,
	names?: Awaited<Resources["inventoryNames"]>,
): string {
	if (!failure) return "";
	if (
		!(
			failure instanceof BackpackItemInvalid ||
			failure instanceof ItemPropertyInvalid ||
			failure instanceof InventoryMutationError
		)
	)
		return sessionFeedback(failure);
	const problem = failure.problem;
	if (!problem) return sessionFeedback(failure);
	switch (problem.kind) {
		case "quantity":
			return `Enter a quantity from ${problem.minimum} to ${problem.maximum}.`;
		case "incompatible":
			return `This item cannot go in the ${equipmentLabel(problem.slot).toLowerCase()} slot.`;
		case "resizeUnsupported":
			return "Choose a supported backpack with matching saved capacity and slots.";
		case "resizeOccupied":
			return "Empty the backpack's last slots before shrinking it; slots with extra saved data must be preserved.";
		case "quality":
			return "Choose a supported item quality.";
		case "settings":
			return "Choose valid backpack item settings.";
		case "property":
			return "Enter a valid item property.";
		case "trinket":
			return "Choose valid trinket settings.";
		case "noRoll":
			return "No matching trinket roll was found. Try a different value.";
		case "pending":
			return "Finish the inventory change before editing this item.";
		case "stale":
			return "This item is no longer editable in this inventory.";

		case "backpackStale":
			return "This item is no longer editable in this backpack.";
		case "unsupportedEdit":
			return "This item does not support that edit.";
		case "unsupportedProperty":
			return "This item does not support that property edit.";
		case "unsupportedColor":
			return "This saved color cannot be edited safely.";
		case "trinketContext":
			return "This trinket's saved seed or context is not supported.";
		case "locked":
			return "The trinket slot is locked for this farmer.";
		case "occupied":
			return "This slot is occupied. Choose an empty slot.";
		case "emptySource":
			return "Choose an item to move; the source slot is empty.";
		case "missingSlot":
			return "A selected slot is no longer available in its backpack. Choose the destination again.";
		case "changedSlot":
			return "A selected equipment location changed. Choose the destination again.";
		case "transferSelection":
			return "Choose the items to transfer";
		case "transferDuplicate":
			return "Selected item handles must be unique";
		case "transferOwner":
			return "A selected item no longer belongs to its inventory";
		case "transferMissing":
			return "A selected item is no longer available";
		case "containerType":
			return "This container's type cannot be changed";
		case "binType":
			return "Mini-Shipping Bins can only expand to a Chest";
		case "binWallet":
			return "This bin holds separate-wallet items that a Chest would not show.";
		// Use labeled counts so a single free slot and an empty chest both
		// read naturally, without inflecting two independent quantities.
		case "transferSpace": {
			// Resolve the captured destination against the same catalogs as the panel.
			const owner = problem.owner;
			const label =
				typeof owner === "string"
					? owner
					: storageOwnerName(owner, names?.items ?? {}, names?.places ?? {});
			return `Not enough space in ${label}. Slots needed: ${problem.needed}. Free slots: ${problem.free}.`;
		}
		case "containerSpace":
			return `The new container is too small. Occupied slots: ${problem.occupied}. Capacity: ${problem.capacity}.`;
		case "organize":
			return "This inventory cannot be organized safely";
		case "slotUnavailable":
			return "This slot is no longer available in this backpack.";
		case "alreadyEmpty":
			return "This slot is already empty.";
		case "unknownItem":
			return "This item is not available in the catalog.";
		case "catalog":
			return "Could not load the item catalog.";
	}
}
