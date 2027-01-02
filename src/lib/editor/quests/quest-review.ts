import { Schema } from "effect";

// Capture display facts before the command can remove the journal entry.
// A missing title is different from a player-supplied copy of our fallback.
export const questReviewSchema = Schema.Struct({
	kind: Schema.Literal("quest-edit"),
	action: Schema.Literals(["reward", "days", "complete", "remove"]),
	title: Schema.String,
	id: Schema.NullOr(Schema.String),
	untitled: Schema.Boolean,
});
export type QuestReview = typeof questReviewSchema.Type;

// Review reconstructs each side from saved data, independent of retained edits.
export const questFields = ["status", "reward", "days"] as const;
export interface QuestComparison {
	readonly kind: "quest-edit";
	readonly title: string;
	readonly id: string | undefined;
	readonly unknown: boolean;
	readonly untitled: boolean;
	readonly unnamed: boolean;
	readonly field?: (typeof questFields)[number];
}
