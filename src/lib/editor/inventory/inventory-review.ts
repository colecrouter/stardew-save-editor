import { Schema } from "effect";

import { equipmentSlots } from "./equipment.ts";
import type { ItemPropertyChange } from "./item-properties.ts";

// A location belongs to the operation's original owner. Numbered slots stay
// zero-based until presentation, while equipment retains the game's field ID.
export const inventoryPosition = Schema.Struct({
	owner: Schema.String,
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
		owner: Schema.String,
		name: Schema.String,
		descriptionKey: Schema.optionalKey(Schema.String),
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
		owner: Schema.String,
	}),
	Schema.Struct({
		kind: Schema.Literal("inventory-transfer"),
		owner: Schema.String,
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
