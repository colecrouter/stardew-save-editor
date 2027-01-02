import { Schema } from "effect";

// Keep the object ID alongside its English catalog name so history can use
// the same lookup as the editor after a language switch.
export const progressReviewSchema = Schema.Struct({
	kind: Schema.Literal("progress-edit"),
	collection: Schema.Literals(["shipping", "fishing"]),
	id: Schema.String,
	name: Schema.String,
});
export type ProgressReview = typeof progressReviewSchema.Type;
export interface ProgressComparison {
	readonly kind: ProgressReview["collection"];
	readonly id: string;
	readonly name: string;
	readonly farmer: string;
	readonly count: number;
}
