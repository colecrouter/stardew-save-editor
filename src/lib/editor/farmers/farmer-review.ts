import { Schema } from "effect";

// A reassignment is a single operation. The comparison separately projects
// the resulting role and home for each farmer from the two documents.
export const farmerReviewSchema = Schema.Struct({
	kind: Schema.Literal("farmer-edit"),
});
export type FarmerReview = typeof farmerReviewSchema.Type;
