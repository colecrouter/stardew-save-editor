import type { equipmentLabels, EquipmentSlot } from "../equipment.ts";
import type { inventoryQualities } from "../inventory-policy.ts";
// Share reactive captions with navigation and both inventory grids. Keep the
// serialized slot keys independent of the language used to display them.
const labels = $derived({
	inventory: "Inventory",
	/* @wc-context: Slot state */
	empty: "Empty",
	equipment: {
		hat: "Hat",
		leftRing: "Left ring",
		rightRing: "Right ring",
		boots: "Boots",
		shirtItem: "Shirt",
		pantsItem: "Pants",
		trinketItem: "Trinket",
	} satisfies typeof equipmentLabels,
});
export function inventoryTitle() {
	return labels.inventory;
}
export function emptySlotLabel() {
	return labels.empty;
}
export function equipmentLabel(key: EquipmentSlot) {
	return labels.equipment[key];
}

// Keep the entire confirmation translatable when an item has no known name.
export function slotNotice(kind: "add" | "remove", name: string | undefined) {
	if (kind === "add")
		return name !== undefined && name !== "" ? `Added ${name}.` : "Added item.";
	return name !== undefined && name !== ""
		? `Removed ${name}.`
		: "Removed item.";
}

// Review and Community still consume the English quality definitions. Check
// the extractable captions against their literal types until those views migrate.
type Quality = (typeof inventoryQualities)[number];
const qualityLabels = $derived({
	0: "Normal",
	1: "Silver",
	2: "Gold",
	4: "Iridium",
} satisfies { [Q in Quality as Q["value"]]: Q["label"] });
export function qualityLabel(value: Quality["value"]) {
	return qualityLabels[value];
}

const fieldLabels = $derived({ quantity: "Quantity", quality: "Quality" });
export function inventoryFieldLabels() {
	return fieldLabels;
}
