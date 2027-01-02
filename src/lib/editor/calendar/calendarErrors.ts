import type { GameDate, WeatherId } from "./calendar.ts";

// Name each rejection by what the player can act on. Several planner checks
// share a code when the recovery is identical, while `message` keeps the exact
// English diagnostic for history, tests and unrelated consumers.
export type CalendarIssue =
	| {
			readonly code:
				| "state"
				| "season-saved"
				| "missing"
				| "ambiguous"
				| "bowl"
				| "tile"
				| "changed"
				| "watering"
				| "field"
				| "season"
				| "weekday"
				| "weather";
	  }
	// Limits travel with the code so display text cannot drift from the rule.
	| { readonly code: "year" | "day"; readonly max: number }
	// A fixed forecast names the winning rule through its weather and date.
	| {
			readonly code: "forced";
			readonly weather: WeatherId;
			readonly date: GameDate;
	  };

// Pure calendar planners are shared with the proxy-backed editor. Mark only
// deliberate validation rejections so Effect adapters never relabel defects.
export class CalendarDocumentError extends Error {
	override name = "CalendarDocumentError";
	readonly issue: CalendarIssue;
	constructor(issue: CalendarIssue, message: string) {
		super(message);
		this.issue = issue;
	}
}
