import { Schema } from "effect";

import type {
	AppearanceChange,
	AppearanceView,
} from "./appearance-operations.ts";

// Keep the original subject and committed value after subsequent edits.
// In particular a hairstyle's saved ID can differ from its picker position.
export const appearanceReviewSchema = Schema.Struct({
	kind: Schema.Literal("appearance-edit"),
	name: Schema.NullOr(Schema.String),
	field: Schema.Literals([
		"name",
		"favorite",
		"gender",
		"hair",
		"skin",
		"accessory",
		"hair-color",
		"eye-color",
	]),
	value: Schema.Union([Schema.String, Schema.Int]),
});
export type AppearanceReview = typeof appearanceReviewSchema.Type;

// Match the technical report's keys to domain fields while we still have
// the projection. Never infer the field by parsing a combined row label.
export function appearanceReviewFields(
	owner: AppearanceView,
): Readonly<Record<string, AppearanceChange["kind"]>> {
	return {
		Name: "name",
		"Favorite thing": "favorite",
		Gender: "gender",
		...Object.fromEntries(
			owner.numbers.map(({ key, label }) => [
				key === "hair" ? "Hairstyle ID" : label,
				key,
			]),
		),
		...Object.fromEntries(owner.colors.map(({ key, label }) => [label, key])),
	};
}
