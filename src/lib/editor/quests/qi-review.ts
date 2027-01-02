import { Schema } from "effect";

// A single operation covers activation and any required board eviction.
// Names here are catalog fallbacks captured at the time of the edit.
export const qiReviewSchema = Schema.Struct({
	kind: Schema.Literal("qi-edit"),
	key: Schema.String,
	name: Schema.String,
	action: Schema.Literals(["offer", "remove", "accept", "cancel"]),
});
export type QiReview = typeof qiReviewSchema.Type;

// Net changes remain available even after the operation leaves the journal.
export interface QiRecord {
	readonly key: string;
	readonly name: string;
	readonly state: string | undefined;
	readonly offered: boolean;
	readonly dueDate: number | undefined;
}
export const qiFields = ["status", "offered", "deadline"] as const;
export interface QiComparison {
	readonly before: QiRecord | undefined;
	readonly after: QiRecord | undefined;
	readonly field?: (typeof qiFields)[number] | undefined;
}
