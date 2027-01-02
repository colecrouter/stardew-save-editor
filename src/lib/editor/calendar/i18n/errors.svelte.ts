import { FieldValidationError } from "../../fields/field.ts";
import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import {
	CalendarRuleViolation,
	CalendarStateInvalid,
} from "../calendar-operations.ts";
import { MAX_YEAR } from "../calendar.ts";
import type { CalendarIssue } from "../calendarErrors.ts";
import { weatherReason } from "./calendar.svelte.ts";

// Issues with no details have fixed wording. Year, day and fixed-weather
// rejections carry values, so they are composed below instead.
const messages = $derived({
	state: "This save’s calendar data is unsupported.",
	"season-saved": "This save’s season is not one the game recognizes.",
	missing:
		"This save is missing the date, host statistics or locations needed to change the calendar.",
	ambiguous:
		"Some farm objects share the same identity, so their watering cannot be updated safely.",
	bowl: "A pet bowl is missing its building ID.",
	tile: "A tilled tile is missing its map coordinates.",
	changed:
		"Farm objects changed. Undo that edit before changing the date or weather.",
	watering: "The recorded watering no longer matches the farm.",
	field: "Choose a year, season or day to change.",
	season: "Choose a valid season.",
	weekday: "Choose today or tomorrow.",
	weather: "This weather is not allowed on this date.",
} satisfies Record<
	Exclude<CalendarIssue["code"], "year" | "day" | "forced">,
	string
>);

function calendarIssue(issue: CalendarIssue) {
	if (issue.code === "year") return `The year must be from 1 to ${issue.max}.`;
	if (issue.code === "day") return `The day must be from 1 to ${issue.max}.`;
	// Use the same sentence as the explanation beside the disabled weather.
	if (issue.code === "forced") return weatherReason(issue.weather, issue.date);
	return messages[issue.code];
}

// Calendar forms can fail while reading the typed date, applying the calendar
// rules, or in the shared session. Describe each known kind in that order and
// leave anything else to the session's own fallback.
export function calendarFeedback(failure: { readonly message: string }) {
	if (failure instanceof FieldValidationError)
		return `Choose Year 1–${MAX_YEAR}, a season, and Day 1–28.`;
	return failure instanceof CalendarRuleViolation ||
		failure instanceof CalendarStateInvalid
		? calendarIssue(failure.issue)
		: sessionFeedback(failure);
}
