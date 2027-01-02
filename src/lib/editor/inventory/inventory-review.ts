import { Schema } from "effect";

import { storageAddress } from "../storage/storage-address.ts";
import { storageCapabilities } from "../storage/storage-policy.ts";
import { equipmentSlots } from "./equipment.ts";
import type { InventoryContainer } from "./inventory-containers.ts";
import type { ItemPropertyChange } from "./item-properties.ts";

// Farmer names are literal player text. Storage labels also need the original
// location, coordinates and type, even after a container has been converted.
const inventoryOwner = Schema.Union([
	Schema.String,
	Schema.Struct({
		name: Schema.String,
		address: storageAddress,
		storage: Schema.Struct({
			source: Schema.Literals(["chest", "fridge", "machine", "building"]),
			typeId: Schema.optionalKey(Schema.String),
		}),
	}),
]);
export type ReviewOwner = typeof inventoryOwner.Type;

export function reviewOwner(owner: InventoryContainer): ReviewOwner {
	const chest = owner.storage;
	if (!chest) return owner.name;
	// Capture only the detached display facts. The live storage lens also contains
	// the save's entire item list and must never escape into history.
	const { source, typeId } = storageCapabilities(chest.container, chest.source);
	return {
		name: chest.label,
		address: chest.address,
		storage: { source, ...(typeId !== undefined ? { typeId } : {}) },
	};
}

// A location belongs to the operation's original owner. Numbered slots stay
// zero-based until presentation, while equipment retains the game's field ID.
export const inventoryPosition = Schema.Struct({
	owner: inventoryOwner,
	slot: Schema.Union([Schema.Finite, Schema.Literals(equipmentSlots)]),
});
export type InventoryPosition = typeof inventoryPosition.Type;

// Review stores only the property identifier and display identity, never the
// full item or a mutable reference to the current slot. New editable fields
// must also be representable by this schema at the write boundary.
const fields = [
	"defenseBonus",
	"immunityBonus",
	"minDamage",
	"maxDamage",
	"knockback",
	"speed",
	"addedPrecision",
	"addedDefense",
	"addedAreaOfEffect",
	"critChance",
	"critMultiplier",
	"price",
	"edibility",
	"isBottomless",
	"color",
	"clothesColor",
	"trinket:level",
	"trinket:interval",
	"trinket:freeze",
	"trinket:duration",
	"trinket:type",
	"trinket:minDamage",
	"trinket:delay",
	"trinket:variant",
] as const satisfies readonly ItemPropertyChange["property"][];
export const inventoryReviewSchema = Schema.Union([
	Schema.Struct({
		kind: Schema.Literal("inventory-field"),
		owner: inventoryOwner,
		name: Schema.String,
		descriptionKey: Schema.optionalKey(Schema.String),
		displayNameFormat: Schema.optionalKey(Schema.String),
		property: Schema.Literals(["stack", "quality", ...fields]),
		value: Schema.Union([Schema.Finite, Schema.Boolean, Schema.String]),
	}),
	Schema.Struct({
		kind: Schema.Literals(["item-place", "item-remove", "item-stack"]),
		position: inventoryPosition,
	}),
	Schema.Struct({
		kind: Schema.Literals(["move", "swap"]),
		from: inventoryPosition,
		to: inventoryPosition,
	}),
	Schema.Struct({
		kind: Schema.Literals(["inventory-organize", "reorder"]),
		owner: inventoryOwner,
	}),
	Schema.Struct({
		kind: Schema.Literal("inventory-transfer"),
		owner: inventoryOwner,
		count: Schema.Finite,
	}),
	Schema.Struct({
		kind: Schema.Literal("chest-type"),
		name: Schema.String,
		descriptionKey: Schema.String,
	}),
	Schema.Struct({
		kind: Schema.Literal("storage-quality"),
		count: Schema.Finite,
		quality: Schema.Finite,
	}),
]);
export type InventoryReview = typeof inventoryReviewSchema.Type;
