import { Schema } from "effect";

// Capture the exact committed ID, including mod spellings. A later edit can
// reverse membership, so history cannot infer the action from the current save.
export const eventReviewSchema = Schema.Struct({
	kind: Schema.Literal("event-edit"),
	id: Schema.String,
	seen: Schema.Boolean,
});
export type EventReview = typeof eventReviewSchema.Type;
