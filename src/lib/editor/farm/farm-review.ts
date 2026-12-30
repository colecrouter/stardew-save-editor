import { Schema } from "effect";

import { FarmSettingsChangeSchema } from "./farm-settings.ts";

// One command can update several shared fields. Keep the decoded request
// together so the history formatter never needs a fresh save snapshot.
export const farmReviewSchema = Schema.Struct({
	kind: Schema.Literal("farm-edit"),
	change: FarmSettingsChangeSchema,
});
export type FarmReview = typeof farmReviewSchema.Type;
