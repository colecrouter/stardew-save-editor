import { sessionFeedback } from "../../session/i18n/errors.svelte.ts";
import {
	FarmerRosterInvalid,
	type swapReasons,
} from "../farmer-roster-operations.ts";

// Check the English source against the domain and resolve the active language at display time.
const messages = $derived({
	list: "The saved farmer list is unsupported.",
	identity:
		"Farmer identities must be present and unique before reassigning slots.",
	home: "Each farmer needs a supported saved home location.",
	cellars: "The saved cellar assignments are unsupported.",
	ambiguousCellars:
		"The saved cellar assignments are ambiguous or unsupported.",
	hostCellar: "The saved host cellar assignment is ambiguous.",
	duplicateHome: "Farmer slot homes are ambiguous.",
	locations: "The saved home locations are unsupported.",
	duplicateCabin: "A farmhand home matches more than one cabin.",
	selection: "Choose two current farmers.",
	missing: "A selected farmer is no longer available.",
	host: "The roster needs a host.",
	assignment: "A saved home assignment is unavailable.",
	invalidHost: "The selected farmer cannot become the host.",
} satisfies typeof swapReasons);
export function rosterIssue(issue: keyof typeof swapReasons) {
	return messages[issue];
}

// Inventory and session failures can travel through the same command.
export function swapFeedback(failure: { readonly message: string }) {
	return failure instanceof FarmerRosterInvalid && failure.issue !== undefined
		? rosterIssue(failure.issue)
		: sessionFeedback(failure);
}
