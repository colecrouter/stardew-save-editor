import { Schema } from "effect";

// Record the validated action with the original villager key. A later change
// to membership or points cannot alter an earlier history entry.
export const relationshipsReviewSchema = Schema.Struct({
	kind: Schema.Literal("relationships-edit"),
	edit: Schema.Union([
		Schema.Struct({
			farmerId: Schema.String,
			kind: Schema.Literals(["add", "remove"]),
			name: Schema.String,
		}),
		Schema.Struct({
			farmerId: Schema.String,
			kind: Schema.Literals(["points", "gifts"]),
			name: Schema.String,
			value: Schema.Finite,
		}),
	]),
});
export type RelationshipsReview = typeof relationshipsReviewSchema.Type;

// Membership changes have no field. Scalar changes refer to the saved leaf.
export const relationshipFields = ["points", "gifts"] as const;
export interface RelationshipsComparison {
	readonly name: string;
	readonly farmer: string;
	readonly field?: (typeof relationshipFields)[number];
}
