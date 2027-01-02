import { Schema } from "effect";

// Capture the pet's name before the operation. A later rename must not
// rewrite earlier history, and an absent name is distinct from player text.
export const petReviewSchema = Schema.Struct({
	kind: Schema.Literal("pet-edit"),
	name: Schema.NullOr(Schema.String),
	edit: Schema.Union([
		Schema.Struct({ kind: Schema.Literal("name"), value: Schema.String }),
		Schema.Struct({ kind: Schema.Literal("friendship"), value: Schema.Finite }),
		Schema.Struct({
			kind: Schema.Literal("appearance"),
			value: Schema.Struct({ petType: Schema.String, breedId: Schema.String }),
		}),
	]),
});
export type PetReview = typeof petReviewSchema.Type;

// The net comparison uses the pet's final name and each saved leaf, even
// when one appearance command changed both the species and the breed.
export const petFields = ["name", "friendship", "type", "breed"] as const;
export interface PetComparison {
	readonly name: string | undefined;
	readonly field?: (typeof petFields)[number];
}
