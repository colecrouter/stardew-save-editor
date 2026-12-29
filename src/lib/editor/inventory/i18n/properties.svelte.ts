import type { ItemPropertyField } from "../item-properties.ts";
import type { FROG_VARIANTS, QuiverType } from "../TrinketStats.ts";
// Every editable property must have a caption. Never pass translated labels
// back into validation, history or the serialized field key.
const captions = $derived({
	defenseBonus: "Defense",
	immunityBonus: "Immunity",
	minDamage: "Minimum damage",
	maxDamage: "Maximum damage",
	knockback: "Knockback",
	speed: "Speed",
	addedPrecision: "Precision",
	addedDefense: "Defense",
	addedAreaOfEffect: "Area of effect",
	critChance: "Critical chance",
	critMultiplier: "Critical multiplier",
	price: "Base price",
	edibility: "Edibility",
	isBottomless: "Bottomless",
	color: "Color",
	clothesColor: "Color",
	"trinket:level": "Level",
	"trinket:interval": "Orb interval",
	"trinket:freeze": "Freeze time",
	"trinket:duration": "Speed boost",
	"trinket:type": "Type",
	"trinket:minDamage": "Damage",
	"trinket:delay": "Fire rate",
	"trinket:variant": "Color",
} satisfies Record<ItemPropertyField["property"], string>);

const hints: Partial<Record<ItemPropertyField["property"], string>> = $derived({
	"trinket:interval": "Seconds · best 3.0",
	"trinket:freeze": "Seconds · best 4.0",
	"trinket:duration": "Seconds · best 10",
	"trinket:delay": "Seconds between shots",
});

export function propertyCaption(key: ItemPropertyField["property"]) {
	return captions[key];
}
export function propertyHint(field: ItemPropertyField) {
	if (field.property === "trinket:level" && field.max !== undefined)
		return `/ ${field.max}`;
	if (
		field.property === "trinket:minDamage" &&
		field.damageCeiling !== undefined
	)
		return `–${field.damageCeiling}`;
	return hints[field.property];
}
export function propertyTitle(field: ItemPropertyField) {
	return field.earningsLimited === true
		? "Maximum level depends on this farmer's total money earned."
		: undefined;
}

// Keep game values on every option. Native selects stringify them only while
// rendered, and the field adapter restores their original types on submission.
const quivers = $derived({
	/* @wc-context: Quiver type */
	normal: "Normal",
	rapid: "Rapid",
	heavy: "Heavy",
	perfect: "Perfect",
} satisfies Record<QuiverType, string>);
const frogs = $derived({
	0: "Green",
	1: "Brown",
	2: "Blue-Green",
	3: "Blue",
	4: "Red",
	5: "Yellow",
	6: "Void",
	7: "Prismatic",
} satisfies Record<(typeof FROG_VARIANTS)[number], string>);
export function propertyOptions(
	key: ItemPropertyField["property"],
): readonly { value: number | string; label: string }[] {
	if (key === "trinket:type")
		return Object.entries(quivers).map(([value, label]) => ({ value, label }));
	if (key === "trinket:variant")
		return Object.entries(frogs).map(([id, label]) => ({
			value: Number(id),
			label,
		}));
	return [];
}
