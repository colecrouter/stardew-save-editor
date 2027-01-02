import { Schema } from "effect";

import type { ChildView } from "./children-data.ts";

// Each step captures its own names, including the rename following a combined edit.
export const childrenReviewSchema = Schema.Struct({
	kind: Schema.Literal("children-edit"),
	name: Schema.String,
	newName: Schema.optionalKey(Schema.String),
});
export type ChildrenReview = typeof childrenReviewSchema.Type;

// Net differences use the original and final hats independently of edit history.
export const childFields = [
	"name",
	"gender",
	"skin",
	"days",
	"stage",
	"hat",
] as const;
export interface ChildrenComparison {
	readonly name: string;
	readonly home: string | undefined;
	readonly field?: (typeof childFields)[number] | undefined;
	readonly hat: ChildView["hat"];
	readonly previousHat?: ChildView["hat"] | undefined;
}
