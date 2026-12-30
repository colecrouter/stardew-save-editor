import { Schema } from "effect";

import type { CharacterView } from "./character-operations.ts";

// History keeps stable field keys, never localized labels. A profession uses
// its saved ID because several choices can have the same translated name.
export const characterReviewSchema = Schema.Struct({
	kind: Schema.Literal("character-edit"),
	field: Schema.String,
	value: Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]),
	farmer: Schema.optionalKey(Schema.String),
});
export type CharacterReview = typeof characterReviewSchema.Type;

export interface CharacterComparison {
	readonly field: string;
	readonly before?: readonly number[];
	readonly after?: readonly number[];
}

// The existing report pairs fields using technical labels. Carry display keys
// alongside it so a locale switch never needs to parse the report's prose.
export function characterRecord(owner: CharacterView) {
	const fields: Record<string, string> = {
		Gold: "gold",
		"Backpack slots": "slots",
		"House level": "houseLevel",
		Professions: "professions",
		"Mastery experience": "masteryExperience",
		"Mastery levels spent": "masterySpent",
	};
	for (const field of [...owner.details.numbers, ...owner.details.wallet])
		fields[field.label] = field.key;
	for (const skill of owner.skills) {
		fields[`${skill.label} level`] = `level:${skill.key}`;
		fields[`${skill.label} experience`] = `experience:${skill.key}`;
	}
	return { fields, professions: owner.professions.values };
}
