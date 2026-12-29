import { Schema } from "effect";

import { SEASONS } from "./calendar.ts";

export const calendarDateSchema = Schema.Struct({
	year: Schema.Finite,
	season: Schema.Literals(SEASONS),
	day: Schema.Finite,
});

// Record the result of a partial date edit and the weather choice for its
// original day. Later commands can change both before Review is opened.
export const calendarReviewSchema = Schema.Union([
	Schema.Struct({
		kind: Schema.Literal("calendar-date"),
		date: calendarDateSchema,
	}),
	Schema.Struct({
		kind: Schema.Literal("calendar-weather"),
		day: Schema.Literals(["today", "tomorrow"]),
		value: Schema.String,
	}),
]);
export type CalendarReview = typeof calendarReviewSchema.Type;
