import { Schema } from "effect";

import type { AppearanceChange } from "./appearance-operations.ts";

// History and the net comparison identify a field by the same domain keys.
export const appearanceFields = [
	"name",
	"favorite",
	"gender",
	"hair",
	"skin",
	"accessory",
	"hair-color",
	"eye-color",
] as const satisfies readonly AppearanceChange["kind"][];

// Keep the original subject and committed value after subsequent edits.
// In particular a hairstyle's saved ID can differ from its picker position.
export const appearanceReviewSchema = Schema.Struct({
	kind: Schema.Literal("appearance-edit"),
	name: Schema.NullOr(Schema.String),
	field: Schema.Literals(appearanceFields),
	value: Schema.Union([Schema.String, Schema.Int]),
});
export type AppearanceReview = typeof appearanceReviewSchema.Type;
