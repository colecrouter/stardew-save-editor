import { Schema } from "effect";

// The committed request captures the recipe key and the exact action.
// Knowledge and production counts have different save semantics.
const target = {
	farmerId: Schema.String,
	recipeKind: Schema.Literals(["cooking", "crafting"]),
	name: Schema.String,
};
export const changeSchema = Schema.Union([
	Schema.Struct({
		...target,
		kind: Schema.Literal("known"),
		value: Schema.Boolean,
	}),
	Schema.Struct({
		...target,
		kind: Schema.Literal("count"),
		value: Schema.Number.check(
			Schema.isInt(),
			Schema.isBetween({ minimum: 0, maximum: 2147483647 }),
		),
	}),
	Schema.Struct({ ...target, kind: Schema.Literal("reset") }),
]);
export type RecipeChange = typeof changeSchema.Type;
export const recipeReviewSchema = Schema.Struct({
	kind: Schema.Literal("recipe-edit"),
	change: changeSchema,
});
export type RecipeReview = typeof recipeReviewSchema.Type;
