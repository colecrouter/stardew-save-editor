import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import {
	EventInvalid,
	type EventIssue,
	type eventReasons,
} from "../event-operations.ts";

// Both a disabled event and a rejected command may describe the same restriction.
const messages = $derived({
	farmer: "Choose a farmer with an unambiguous saved identifier.",
	list: "This farmer's saved event list is unsupported.",
	ambiguous:
		"This imported event ID is ambiguous or cannot be edited without changing its saved representation.",
	request: "Choose a valid event edit.",
	invalidId:
		"Use a plain, exact event ID without spaces, slashes, boolean literals or imprecise numbers.",
	exactId: "Choose the exact saved event ID to remove.",
} satisfies typeof eventReasons);

export function eventIssue(issue: EventIssue) {
	return messages[issue];
}

export function eventFeedback(failure: { readonly message: string }) {
	return failure instanceof EventInvalid
		? eventIssue(failure.issue)
		: sessionFeedback(failure);
}
