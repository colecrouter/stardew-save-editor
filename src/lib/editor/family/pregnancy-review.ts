import { Schema } from "effect";

import type { GameDate } from "../calendar/calendar.ts";
import type { PregnancyView } from "./pregnancy-data.ts";

// Keep a snapshot of player names. Only villager keys use game translations.
export const pregnancyReviewSchema = Schema.Struct({
	kind: Schema.Literal("pregnancy-edit"),
	villager: Schema.Boolean,
	spouse: Schema.optionalKey(Schema.String),
	expecting: Schema.Boolean,
});
export type PregnancyReview = typeof pregnancyReviewSchema.Type;

// Compare absolute dates so advancing the calendar never changes Review.
export function pregnancyState(view: PregnancyView) {
	return { expecting: view.expecting, due: view.due };
}
export interface PregnancyState {
	readonly expecting: boolean;
	readonly due: GameDate | undefined;
}
export interface PregnancyComparison {
	readonly farmer: string;
	readonly spouse: string | undefined;
	readonly villager: boolean;
	readonly before: PregnancyState | undefined;
	readonly after: PregnancyState | undefined;
	readonly field: "expecting" | "date" | "couple";
}
