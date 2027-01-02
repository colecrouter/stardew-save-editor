import { Schema } from "effect";

import type { CommunityRequirementView } from "./community-data.ts";

// Keep the identity observed at edit time. A later save revision may no longer
// contain the bundle, and the user may have switched languages in the meantime.
export const communityReviewSchema = Schema.Struct({
	kind: Schema.Literal("community-edit"),
	target: Schema.Union([
		Schema.Struct({
			action: Schema.Literal("requirements"),
			name: Schema.String,
		}),
		Schema.Struct({
			action: Schema.Literals(["membership", "theater"]),
			value: Schema.Boolean,
		}),
		Schema.Struct({
			action: Schema.Literals(["room", "project"]),
			room: Schema.Finite,
			value: Schema.Boolean,
		}),
		Schema.Struct({
			action: Schema.Literals(["donation", "bundle", "reward"]),
			name: Schema.String,
			value: Schema.Boolean,
		}),
	]),
});
export type CommunityReview = typeof communityReviewSchema.Type;

// Retain typed donation facts alongside the existing English comparison.
// This keeps translated item names out of change detection.
export type CommunityRecord =
	| { type: "route"; membership: boolean | undefined }
	| { type: "room"; room: number }
	| {
			type: "bundle";
			name: string;
			requirements: readonly (CommunityRequirementView & {
				objectName: string | undefined;
			})[];
	  };
export const communityFields = [
	"route",
	"theater",
	"restored",
	"completed",
	"needed",
	"requirements",
	"reward",
	"donations",
] as const;
export type CommunityField = (typeof communityFields)[number];
export interface CommunityComparison {
	field: CommunityField;
	before: CommunityRecord;
	after: CommunityRecord;
}
