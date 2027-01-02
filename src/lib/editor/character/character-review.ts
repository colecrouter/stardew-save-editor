import { Schema } from "effect";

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
