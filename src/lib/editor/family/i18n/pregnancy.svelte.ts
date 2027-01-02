import { MAX_YEAR } from "../../calendar/calendar.ts";
import { formatDate } from "../../calendar/i18n/calendar.svelte.ts";
import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import type { PregnancyRequirement, PregnancyView } from "../pregnancy-data.ts";
import { PregnancyInvalid } from "../pregnancy-operations.ts";
import { spouseName } from "./pregnancy-history.svelte.ts";

// Keep static captions reactive when the language changes.
const labels = $derived({
	invalidChange:
		"Choose a valid pregnancy change and a positive whole number of days.",
});

// Show the same reason for disabled controls and a rejected queued edit.
export function pregnancyReason(problem: PregnancyInvalid["problem"]) {
	switch (problem) {
		case "request":
			return labels.invalidChange;
		case "changed":
			return "The saved marriage changed. Choose the current couple again.";
		case "year":
			return `The due date must remain within year ${MAX_YEAR}.`;
		case "marriage":
			return "No unambiguous saved marriage is available.";
		case "farmer":
			return "Choose a farmer with a unique saved identifier.";
		case "date":
			return "The saved date or pregnancy due date is unsupported.";
	}
}
export function pregnancyError(failure: { readonly message: string }) {
	return failure instanceof PregnancyInvalid
		? pregnancyReason(failure.problem)
		: sessionFeedback(failure);
}

// Translate the complete status, including its punctuation, around the condition.
export function requirementStatus(met: boolean | undefined, label: string) {
	if (met === undefined) return `Unknown: ${label}`;
	return met ? `Met: ${label}` : `Not met: ${label}`;
}

export function requirementText(
	requirement: PregnancyRequirement,
	view: PregnancyView,
) {
	switch (requirement.id) {
		case "nursery":
			return {
				label: "A home has the nursery",
				detail: "Requires house upgrade 2 or higher.",
			};
		case "crib":
			return {
				label: "Crib still in that home",
				detail:
					"The nursery must have a crib; removed or unsupported cribs do not count.",
			};
		case "room":
			return {
				label: "Under two children there, all toddlers",
				detail:
					"Every existing child in that home must be at least 55 days old.",
			};
		case "marriage":
			return {
				label:
					view.kind === "villager"
						? "Married to a villager"
						: "Married to another player",
				detail: `Married to ${spouseName(view.spouse, view.kind === "villager")}.`,
			};
		case "roommates":
			return {
				label: "Not roommates or divorcing",
				detail:
					"Roommates and spouses divorcing tonight cannot receive the question.",
			};
		case "hearts":
			return {
				label: /* @wc-include */ "10 hearts with the spouse",
				detail: "Requires at least 2,500 friendship points.",
			};
		case "duration": {
			const days = requirement.marriedDays;
			return {
				label: "Married at least seven days",
				detail:
					days === undefined
						? "Wedding date unavailable."
						: days === 0
							? "Married today."
							: days === 1
								? "Married one day."
								: `Married ${days} days.`,
			};
		}
		case "expecting":
			return {
				label: "Not already expecting",
				detail: view.due
					? `Due ${formatDate(view.due)}.`
					: view.expecting
						? "The saved due date is unsupported."
						: "No baby is on the way.",
			};
	}
}
